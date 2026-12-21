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
import { getPlatformFeeRate, getPublicAppUrl, getStripeClient, stripeOperation, stripeTaxOperation } from '../services/payments.js';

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

// Stripe's product tax code for shipping charges.
const SHIPPING_TAX_CODE = 'txcd_92010001';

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

    // A destination charge has exactly one connected account, even when the cart has several items.
    const seller = lines[0].seller;
    if (lines.some((line) => line.seller.id !== seller.id)) {
      throw new PaymentRequiredError('Please purchase items from one seller at a time.');
    }
    if (!seller.stripeAccountId) {
      throw new PaymentRequiredError('This seller has not completed Stripe payment setup.');
    }
    const stripeClient = getStripeClient();
    const account = await stripeOperation(() => stripeClient.v2.core.accounts.retrieve(seller.stripeAccountId!, {
      include: ['configuration.recipient'],
    }));
    if (account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status !== 'active') {
      throw new PaymentRequiredError('This seller is not yet ready to receive payments.');
    }
    // Stripe Tax uses the customer's shipping address, so tax follows the delivery address
    // collected here. An address it cannot resolve is rejected before any local records exist.
    const { name, line1, line2, city, region, postalCode, country } = input.shippingAddress;
    const customer = await stripeTaxOperation(() => stripeClient.customers.create({
      email: user.email,
      name,
      shipping: {
        name,
        address: { line1, line2: line2 || undefined, city, state: region, postal_code: postalCode, country },
      },
      tax: { validate_location: 'immediately' },
      metadata: { marketplace_user_id: user.id },
    }));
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

    const subtotalCents = lines.reduce(
      (sum, line) => sum + Math.round(line.product.price * 100) * line.item.quantity,
      0,
    );
    const shippingCents = subtotalCents > 5000 ? 0 : 600;
    const platformFeeCents = Math.round(subtotalCents * getPlatformFeeRate());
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
        tax_behavior: 'exclusive',
      },
    }));
    if (shippingCents > 0) {
      lineItems.push({
        quantity: 1,
        price_data: {
          currency: 'usd',
          product_data: { name: 'Shipping', description: 'Standard shipping', tax_code: SHIPPING_TAX_CODE, metadata: {} },
          unit_amount: shippingCents,
          tax_behavior: 'exclusive',
        },
      });
    }

    const appUrl = getPublicAppUrl();
    // Transfer an exact amount to the seller. The platform keeps its fee plus the tax, which it must
    // remit. (application_fee_amount would send the tax to the seller with the rest of the charge.)
    const stripeSession = await stripeTaxOperation(() => stripeClient.checkout.sessions.create({
      mode: 'payment',
      customer: customer.id,
      client_reference_id: user.id,
      line_items: lineItems,
      metadata: { marketplace_checkout_session_id: localSessionId, charge_pattern: 'destination' },
      payment_intent_data: {
        transfer_data: {
          destination: seller.stripeAccountId!,
          amount: subtotalCents + shippingCents - platformFeeCents,
        },
        metadata: { marketplace_checkout_session_id: localSessionId },
      },
      billing_address_collection: 'auto',
      phone_number_collection: { enabled: false },
      automatic_tax: { enabled: true, liability: { type: 'self' } },
      submit_type: 'auto',
      success_url: `${appUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/checkout?checkout=cancelled`,
      integration_identifier: integrationIdentifier(),
    }));
    await database.update<CheckoutSessionRecord>('checkoutSessions', localSessionId, {
      stripeSessionId: stripeSession.id,
    });

    if (!stripeSession.url) throw new PaymentRequiredError('Stripe did not return a hosted checkout URL');
    return {
      status: 201,
      jsonBody: {
        url: stripeSession.url,
        checkoutSessionId: localSessionId,
        platformFeeRate: getPlatformFeeRate(),
      },
    };
  }),
});
