import { app } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import type { CartItem, Order, OrderItem, Product, Seller, ShippingAddress } from '../../../shared/types/entities.js';
import { BadRequestError, NotFoundError } from '../errors/errorTypes.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { getServices } from '../services/registry.js';
import { getPlatformFeeRate, getStripeClient, getWebhookSecret, stripeOperation } from '../services/payments.js';

interface CheckoutSessionRecord {
  id: string;
  userId: string;
  cartId: string;
  stripeSessionId?: string;
  status: 'pending' | 'paid' | 'fulfilled' | 'failed' | 'expired';
  shippingAddress: ShippingAddress;
  createdAt: string;
  updatedAt: string;
}

interface CheckoutSessionItem {
  id: string;
  checkoutSessionId: string;
  sellerId: string;
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
}

app.http('stripeWebhook', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'stripe/webhook',
  handler: httpHandler(async (request) => {
    const signature = request.headers.get('stripe-signature');
    if (!signature) throw new BadRequestError('Missing Stripe-Signature header');
    const rawBody = await request.text();
    const stripe = getStripeClient();
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, getWebhookSecret());
    } catch {
      throw new BadRequestError('Invalid Stripe webhook signature');
    }

    if (![
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
    ].includes(event.type)) {
      return { status: 202, jsonBody: { received: true, handled: false } };
    }

    const stripeSession = event.data.object as Stripe.Checkout.Session;
    const paymentSucceeded = stripeSession.payment_status === 'paid' && event.type !== 'checkout.session.async_payment_failed';
    const { database } = getServices();
    const checkoutSession = await database.findOne<CheckoutSessionRecord>('checkoutSessions', {
      stripeSessionId: stripeSession.id,
    });
    if (!checkoutSession) throw new NotFoundError('Checkout session', stripeSession.id);
    if (checkoutSession.status === 'fulfilled') {
      return { status: 200, jsonBody: { received: true, duplicate: true } };
    }

    if (!paymentSucceeded) {
      await database.update<CheckoutSessionRecord>('checkoutSessions', checkoutSession.id, { status: 'failed' });
      return { status: 200, jsonBody: { received: true, fulfilled: false } };
    }

    const paymentIntentId = typeof stripeSession.payment_intent === 'string'
      ? stripeSession.payment_intent
      : stripeSession.payment_intent?.id;
    if (!paymentIntentId) throw new BadRequestError('Paid checkout session is missing a PaymentIntent');

    const items = await database.findAll<CheckoutSessionItem>('checkoutSessionItems', {
      filter: { checkoutSessionId: checkoutSession.id },
    });
    if (items.length === 0) throw new NotFoundError('Checkout session items', checkoutSession.id);

    const groups = new Map<string, CheckoutSessionItem[]>();
    for (const item of items) {
      const group = groups.get(item.sellerId) ?? [];
      group.push(item);
      groups.set(item.sellerId, group);
    }

    const feeRate = getPlatformFeeRate();
    const transfers = new Map<string, string>();
    for (const [sellerId, sellerItems] of groups) {
      const seller = await database.findById<Seller>('sellers', sellerId);
      if (!seller?.stripeAccountId) continue;
      const account = await stripeOperation(() => stripe.v2.core.accounts.retrieve(seller.stripeAccountId!, {
        include: ['configuration.recipient'],
      }));
      if (account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status !== 'active') continue;
      const sellerGross = Math.round(sellerItems.reduce(
        (sum, item) => sum + item.unitPrice * item.quantity,
        0,
      ) * 100);
      const transferAmount = Math.max(0, sellerGross - Math.round(sellerGross * feeRate));
      const transfer = await stripe.transfers.create({
        amount: transferAmount,
        currency: 'usd',
        destination: seller.stripeAccountId,
        source_transaction: paymentIntentId,
        transfer_group: checkoutSession.id,
        metadata: {
          marketplace_checkout_session_id: checkoutSession.id,
          marketplace_seller_id: sellerId,
        },
      }, {
        idempotencyKey: `checkout-${checkoutSession.id}-seller-${sellerId}`,
      });
      transfers.set(sellerId, transfer.id);
    }

    await database.transaction(async (trx) => {
      for (const [sellerId, sellerItems] of groups) {
        const now = new Date().toISOString();
        const order = await trx.create<Order>('orders', {
          id: randomUUID(),
          userId: checkoutSession.userId,
          sellerId,
          checkoutSessionId: checkoutSession.id,
          stripePaymentIntentId: paymentIntentId,
          stripeTransferId: transfers.get(sellerId),
          payoutStatus: transfers.has(sellerId) ? 'transferred' : 'pending',
          status: 'processing',
          paymentStatus: 'paid',
          shippingAddress: checkoutSession.shippingAddress,
          total: sellerItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
          createdAt: now,
          updatedAt: now,
        });
        for (const item of sellerItems) {
          await trx.create<OrderItem>('orderItems', {
            id: randomUUID(),
            orderId: order.id,
            productId: item.productId,
            productName: item.productName,
            unitPrice: item.unitPrice,
            quantity: item.quantity,
          });
          const product = await trx.findById<Product>('products', item.productId);
          if (product) {
            await trx.update<Product>('products', product.id, {
              inventory: Math.max(0, product.inventory - item.quantity),
            });
          }
        }
      }
      const cartItems = await trx.findAll<CartItem>('cartItems', { filter: { cartId: checkoutSession.cartId } });
      const purchasedIds = new Set(items.map((item) => item.productId));
      for (const item of cartItems) {
        if (purchasedIds.has(item.productId)) await trx.delete('cartItems', item.id);
      }
      await trx.update<CheckoutSessionRecord>('checkoutSessions', checkoutSession.id, { status: 'fulfilled' });
      await trx.create('stripeEvents', { id: event.id, type: event.type });
    });

    return { status: 200, jsonBody: { received: true, fulfilled: true } };
  }),
});
