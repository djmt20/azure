import type { Currency } from '../../../shared/currency.js';
import { app } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import type { CartItem, Order, OrderItem, ShippingAddress } from '../../../shared/types/entities.js';
import { BadRequestError, NotFoundError } from '../errors/errorTypes.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { getServices } from '../services/registry.js';
import { getConnectWebhookSecret, getPublicAppUrl, getStripeClient, getWebhookSecret } from '../services/payments.js';
import { agreedPayouts, paySellers } from '../services/payouts.js';
import { confirmOrders } from '../services/orderEmails.js';
import { markRefundRejected } from '../services/refunds.js';
import { getLogger } from '../logger.js';
import { changeStock } from '../services/variants.js';

interface CheckoutSessionRecord {
  id: string;
  userId: string;
  cartId: string;
  stripeSessionId?: string;
  status: 'pending' | 'paid' | 'fulfilled' | 'failed' | 'expired';
  shippingAddress: ShippingAddress;
  currency: Currency;
  createdAt: string;
  updatedAt: string;
}

interface CheckoutSessionItem {
  id: string;
  checkoutSessionId: string;
  sellerId: string;
  productId: string;
  productName: string;
  variantId?: string | null;
  variantLabel?: string | null;
  unitPrice: number;
  quantity: number;
  feeRate?: number | null;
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
    const secret = getWebhookSecret();
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, secret);
    } catch {
      throw new BadRequestError('Invalid Stripe webhook signature');
    }

    if (event.type === 'refund.failed') {
      const handled = await markRefundRejected(getServices().database, event.data.object);
      return { status: 200, jsonBody: { received: true, handled } };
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
    if (!checkoutSession) {
      // Every site on the same Stripe account hears about every payment. Accept those that began on
      // another site, or Stripe keeps resending them and may turn this endpoint off. A payment that
      // began here must have a record, so fail and let Stripe retry.
      if (stripeSession.success_url?.startsWith(`${getPublicAppUrl()}/`)) {
        throw new NotFoundError('Checkout session', stripeSession.id);
      }
      getLogger('stripe-webhook').info({ stripeSessionId: stripeSession.id }, 'Ignored a payment from another site');
      return { status: 200, jsonBody: { received: true, handled: false } };
    }
    const alreadyFulfilled = checkoutSession.status === 'fulfilled';

    if (!alreadyFulfilled && !paymentSucceeded && event.type === 'checkout.session.async_payment_failed') {
      await database.update<CheckoutSessionRecord>('checkoutSessions', checkoutSession.id, { status: 'failed' });
      return { status: 200, jsonBody: { received: true, fulfilled: false } };
    }
    // Delayed payment methods can complete Checkout before the payment succeeds.
    if (!paymentSucceeded) return { status: 200, jsonBody: { received: true, fulfilled: false } };

    const paymentIntentId = typeof stripeSession.payment_intent === 'string'
      ? stripeSession.payment_intent
      : stripeSession.payment_intent?.id;
    if (!paymentIntentId) throw new BadRequestError('Paid checkout session is missing a PaymentIntent');

    const items = await database.findAll<CheckoutSessionItem>('checkoutSessionItems', {
      filter: { checkoutSessionId: checkoutSession.id },
    });
    if (items.length === 0) throw new NotFoundError('Checkout session items', checkoutSession.id);

    const chargePattern = stripeSession.metadata?.charge_pattern;
    const payOut = async () => {
      if (chargePattern !== 'separate') return;
      await paySellers({
        database,
        stripe,
        checkoutSessionId: checkoutSession.id,
        paymentIntentId,
        payouts: agreedPayouts(items, stripeSession.metadata!),
      });
    };
    if (alreadyFulfilled) {
      // Stripe redelivers after a failed payout. The orders exist, so only finish paying the sellers.
      await payOut();
      return { status: 200, jsonBody: { received: true, duplicate: true } };
    }

    const groups = new Map<string, CheckoutSessionItem[]>();
    for (const item of items) {
      const group = groups.get(item.sellerId) ?? [];
      group.push(item);
      groups.set(item.sellerId, group);
    }

    const currency: Currency = stripeSession.currency === 'cad' ? 'cad' : 'usd';
    const orders: Order[] = [];
    await database.transaction(async (trx) => {
      for (const [sellerId, sellerItems] of groups) {
        const now = new Date().toISOString();
        const order = await trx.create<Order>('orders', {
          id: randomUUID(),
          userId: checkoutSession.userId,
          sellerId,
          checkoutSessionId: checkoutSession.id,
          stripePaymentIntentId: paymentIntentId,
          // Destination charges, used before multi-seller carts, were transferred by Stripe itself.
          payoutStatus: chargePattern === 'destination' ? 'transferred' : 'pending',
          status: 'processing',
          paymentStatus: 'paid',
          shippingAddress: checkoutSession.shippingAddress,
          total: sellerItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
          // What Stripe charged in. Payments from before sellers chose a currency were all in US dollars.
          currency,
          createdAt: now,
          updatedAt: now,
        });
        orders.push(order);
        for (const item of sellerItems) {
          await trx.create<OrderItem>('orderItems', {
            id: randomUUID(),
            orderId: order.id,
            productId: item.productId,
            productName: item.productName,
            variantId: item.variantId ?? null,
            variantLabel: item.variantLabel ?? null,
            unitPrice: item.unitPrice,
            quantity: item.quantity,
          });
          await changeStock(trx, item.productId, item.variantId, -item.quantity);
        }
      }
      const cartItems = await trx.findAll<CartItem>('cartItems', { filter: { cartId: checkoutSession.cartId } });
      const lineKey = (item: { productId: string; variantId?: string | null }) => `${item.productId}/${item.variantId ?? ''}`;
      const purchased = new Set(items.map(lineKey));
      for (const item of cartItems) {
        if (purchased.has(lineKey(item))) await trx.delete('cartItems', item.id);
      }
      await trx.update<CheckoutSessionRecord>('checkoutSessions', checkoutSession.id, { status: 'fulfilled' });
      await trx.create('stripeEvents', { id: event.id, type: event.type });
    });
    // Once, after the orders are saved: a later redelivery finds them fulfilled and returns above. And
    // before paying the sellers, so that a payout problem does not stop the buyer hearing from us.
    await confirmOrders(database, {
      userId: checkoutSession.userId,
      checkoutSessionId: checkoutSession.id,
      orders,
      lines: items,
      currency,
      address: checkoutSession.shippingAddress,
      stripeSession,
    });
    // After the orders are saved, so that a payout problem never loses a paid order.
    await payOut();

    return { status: 200, jsonBody: { received: true, fulfilled: true } };
  }),
});

app.http('stripeConnectWebhook', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'stripe/connect-webhook',
  handler: httpHandler(async (request) => {
    const signature = request.headers.get('stripe-signature');
    if (!signature) throw new BadRequestError('Missing Stripe-Signature header');
    const rawBody = await request.text();
    const stripeClient = getStripeClient();
    const secret = getConnectWebhookSecret();
    let notification: ReturnType<typeof stripeClient.parseEventNotification>;
    try {
      // Thin notifications contain identifiers, not a snapshot of the account.
      notification = stripeClient.parseEventNotification(rawBody, signature, secret);
    } catch {
      throw new BadRequestError('Invalid Stripe Connect webhook signature');
    }
    const event = await stripeClient.v2.core.events.retrieve(notification.id);
    switch (event.type) {
      case 'v2.core.account[requirements].updated':
      case 'v2.core.account[configuration.recipient].capability_status_updated': {
        if (!('related_object' in event) || !event.related_object?.id) {
          throw new BadRequestError('Stripe Connect event is missing its account');
        }
        // Fetch current requirements instead of caching onboarding state in our database.
        const account = await stripeClient.v2.core.accounts.retrieve(event.related_object.id, {
          include: ['configuration.recipient', 'requirements'],
        });
        getLogger('stripe-connect').info({
          accountId: account.id,
          eventType: event.type,
          requirementsStatus: account.requirements?.summary?.minimum_deadline?.status,
          transfersStatus: account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status,
        }, 'Connected account status changed');
        return { status: 200, jsonBody: { received: true, handled: true } };
      }
      default:
        return { status: 200, jsonBody: { received: true, handled: false } };
    }
  }),
});
