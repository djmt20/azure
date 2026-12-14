import { app } from '@azure/functions';
import { randomBytes, randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import { checkoutSchema, emptyQuerySchema } from '../../../shared/schemas/validation.js';
import type { CartItem, Product, Seller, ShippingAddress } from '../../../shared/types/entities.js';
import { NotFoundError, PaymentRequiredError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateQuery } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';
import { getPlatformFeeRate, getPublicAppUrl, getStripeClient, stripeOperation } from '../services/payments.js';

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

function integrationIdentifier(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  const bytes = randomBytes(8);
  return `marketplace_checkout_${Array.from(bytes, (value) => alphabet[value % alphabet.length]).join('')}`;
}

app.http('createCheckoutSession', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'checkout',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const input = await validateBody(request, checkoutSchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const cart = await database.findById<{ id: string; userId: string }>('carts', input.cartId);
    if (!cart || cart.userId !== user.id) throw new NotFoundError('Cart', input.cartId);

    const cartItems = await database.findAll<CartItem>('cartItems', { filter: { cartId: cart.id } });
    if (cartItems.length === 0) throw new NotFoundError('Cart items', cart.id);

    const lines: Array<{ item: CartItem; product: Product; seller: Seller }> = [];
    for (const item of cartItems) {
      const product = await database.findById<Product>('products', item.productId);
      if (!product || !product.isActive) throw new NotFoundError('Product', item.productId);
      if (item.quantity > product.inventory) {
        throw new PaymentRequiredError(`${product.name} has only ${product.inventory} units available`);
      }
      const seller = await database.findById<Seller>('sellers', product.sellerId);
      if (!seller) throw new NotFoundError('Seller', product.sellerId);
      lines.push({ item, product, seller });
    }

    const stripe = getStripeClient();
    const localSessionId = randomUUID();
    const now = new Date().toISOString();
    await database.transaction(async (trx) => {
      await trx.create<CheckoutSessionRecord>('checkoutSessions', {
        id: localSessionId,
        userId: user.id,
        cartId: cart.id,
        status: 'pending',
        shippingAddress: input.shippingAddress,
        createdAt: now,
        updatedAt: now,
      });
      for (const { item, product } of lines) {
        await trx.create<CheckoutSessionItem>('checkoutSessionItems', {
          id: randomUUID(),
          checkoutSessionId: localSessionId,
          sellerId: product.sellerId,
          productId: product.id,
          productName: product.name,
          unitPrice: product.price,
          quantity: item.quantity,
        });
      }
    });

    const subtotal = lines.reduce((sum, line) => sum + line.product.price * line.item.quantity, 0);
    const shippingAmount = subtotal > 50 ? 0 : 6;
    const taxAmount = Math.round(subtotal * 8) / 100;
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = lines.map(({ item, product }) => ({
      quantity: item.quantity,
      price_data: {
        currency: 'usd',
        product_data: {
          name: product.name,
          description: product.description.slice(0, 500),
          metadata: { marketplace_product_id: product.id, marketplace_seller_id: product.sellerId },
        },
        unit_amount: Math.round(product.price * 100),
      },
    }));
    if (shippingAmount > 0) {
      lineItems.push({
        quantity: 1,
        price_data: {
          currency: 'usd',
          product_data: { name: 'Shipping', description: 'Standard shipping', metadata: {} },
          unit_amount: Math.round(shippingAmount * 100),
        },
      });
    }
    if (taxAmount > 0) {
      lineItems.push({
        quantity: 1,
        price_data: {
          currency: 'usd',
          product_data: { name: 'Estimated tax', description: 'Checkout tax estimate', metadata: {} },
          unit_amount: Math.round(taxAmount * 100),
        },
      });
    }

    const appUrl = getPublicAppUrl();
    const stripeSession = await stripeOperation(() => stripe.checkout.sessions.create({
      mode: 'payment',
      ui_mode: 'form',
      customer_email: user.email,
      client_reference_id: user.id,
      line_items: lineItems,
      metadata: { marketplace_checkout_session_id: localSessionId },
      payment_intent_data: {
        transfer_group: localSessionId,
        metadata: { marketplace_checkout_session_id: localSessionId },
      },
      billing_address_collection: 'auto',
      phone_number_collection: { enabled: false },
      automatic_tax: { enabled: false },
      submit_type: 'auto',
      return_url: `${appUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      integration_identifier: 'custom_embedded_web_0001',
    }));
    await database.update<CheckoutSessionRecord>('checkoutSessions', localSessionId, {
      stripeSessionId: stripeSession.id,
    });

    if (!stripeSession.client_secret) throw new PaymentRequiredError('Stripe did not return a checkout client secret');
    return {
      status: 201,
      jsonBody: {
        client_secret: stripeSession.client_secret,
        checkoutSessionId: localSessionId,
        platformFeeRate: getPlatformFeeRate(),
      },
    };
  }),
});
