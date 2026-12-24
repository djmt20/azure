import { app } from '@azure/functions';
import { randomBytes, randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import { checkoutSchema, emptyQuerySchema } from '../../../shared/schemas/validation.js';
import type { Currency } from '../../../shared/currency.js';
import type { CartItem, Product, Seller, ShippingAddress } from '../../../shared/types/entities.js';
import { NotFoundError, PaymentRequiredError, ValidationError } from '../errors/errorTypes.js';
import { requireShopper } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateQuery } from '../middleware/validateRequest.js';
import { SHIPPING_RULE, shippingBySeller, toCents } from '../services/payouts.js';
import { getServices } from '../services/registry.js';
import { lineName, resolveLine, type ResolvedLine } from '../services/variants.js';
import { getPlatformFeeRate, getPublicAppUrl, getStripeClient, stripeOperation, stripeTaxOperation } from '../services/payments.js';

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
  variantId: string | null;
  variantLabel: string | null;
  unitPrice: number;
  quantity: number;
  /** The seller's fee when the buyer checked out, so that a later change does not alter this order. */
  feeRate: number;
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
    const user = requireShopper(request, auth);
    const cart = await database.findById<{ id: string; userId: string }>('carts', input.cartId);
    if (!cart || cart.userId !== user.id) throw new NotFoundError('Cart', input.cartId);

    const cartItems = await database.findAll<CartItem>('cartItems', { filter: { cartId: cart.id } });
    if (cartItems.length === 0) throw new NotFoundError('Cart items', cart.id);

    const cartLines: Array<{ item: CartItem; product: Product; seller: Seller; line: ResolvedLine }> = [];
    for (const item of cartItems) {
      const product = await database.findById<Product>('products', item.productId);
      if (!product || !product.isActive) throw new NotFoundError('Product', item.productId);
      const line = await resolveLine(database, product, item.variantId);
      const seller = await database.findById<Seller>('sellers', product.sellerId);
      if (!seller) throw new NotFoundError('Seller', product.sellerId);
      cartLines.push({ item, product, seller, line });
    }
    // One Stripe payment charges one currency, so a cart with both is paid in two checkouts, one for each.
    const currencies = [...new Set(cartLines.map(({ seller }) => seller.currency))];
    const currency = input.currency ?? (currencies.length === 1 ? currencies[0] : undefined);
    if (!currency) throw new ValidationError('Your cart has items in more than one currency. Choose which to pay for first.');
    if (!currencies.includes(currency)) throw new ValidationError('Your cart has nothing priced in that currency');
    const lines = cartLines.filter(({ seller }) => seller.currency === currency);
    for (const { item, product, line } of lines) {
      if (item.quantity > line.inventory) {
        throw new PaymentRequiredError(`${lineName(product.name, line.label)} has only ${line.inventory} units available`);
      }
    }

    const stripeClient = getStripeClient();
    const sellers = [...new Map(lines.map(({ seller }) => [seller.id, seller])).values()];
    // Check every seller before charging the buyer, so that nobody pays for an order we cannot pay out.
    await Promise.all(sellers.map(async (seller) => {
      if (!seller.stripeAccountId) {
        throw new PaymentRequiredError(`${seller.displayName} has not completed Stripe payment setup. Remove their items to continue.`);
      }
      const account = await stripeOperation(() => stripeClient.v2.core.accounts.retrieve(seller.stripeAccountId!, {
        include: ['configuration.recipient'],
      }));
      if (account.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status !== 'active') {
        throw new PaymentRequiredError(`${seller.displayName} is not yet ready to receive payments. Remove their items to continue.`);
      }
    }));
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
        currency,
        createdAt: now,
        updatedAt: now,
      });
      for (const { item, product, line, seller } of lines) {
        await trx.create<CheckoutSessionItem>('checkoutSessionItems', {
          id: randomUUID(),
          checkoutSessionId: localSessionId,
          sellerId: product.sellerId,
          productId: product.id,
          productName: product.name,
          variantId: line.variantId,
          variantLabel: line.label,
          unitPrice: line.price,
          quantity: item.quantity,
          feeRate: seller.feeRate ?? getPlatformFeeRate(),
        });
      }
    });

    const shipping = shippingBySeller(lines.map(({ item, product, line }) => ({
      sellerId: product.sellerId, unitPrice: line.price, quantity: item.quantity,
    })), SHIPPING_RULE);
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = lines.map(({ item, product, line }) => ({
      quantity: item.quantity,
      price_data: {
        currency,
        product_data: {
          name: lineName(product.name, line.label).slice(0, 250),
          // Stripe rejects an empty description, so leave it out when the seller has not written one.
          description: (product.shortDescription?.trim() || product.description.trim()).slice(0, 500) || undefined,
          metadata: { marketplace_product_id: product.id, marketplace_seller_id: product.sellerId, ...(line.variantId ? { marketplace_variant_id: line.variantId } : {}) },
        },
        unit_amount: toCents(line.price),
        tax_behavior: 'exclusive',
      },
    }));
    for (const seller of sellers) {
      const shippingCents = shipping.get(seller.id)!;
      if (shippingCents === 0) continue;
      lineItems.push({
        quantity: 1,
        price_data: {
          currency,
          product_data: {
            name: sellers.length > 1 ? `Shipping from ${seller.displayName}` : 'Shipping',
            description: 'Standard shipping',
            tax_code: SHIPPING_TAX_CODE,
            metadata: { marketplace_seller_id: seller.id },
          },
          unit_amount: shippingCents,
          tax_behavior: 'exclusive',
        },
      });
    }

    const appUrl = getPublicAppUrl();
    // Separate charges and transfers: the platform is charged once for the whole cart, then the webhook
    // pays each seller from that charge. The platform keeps its fee plus the tax, which it must remit.
    const stripeSession = await stripeTaxOperation(() => stripeClient.checkout.sessions.create({
      mode: 'payment',
      customer: customer.id,
      client_reference_id: user.id,
      line_items: lineItems,
      metadata: {
        marketplace_checkout_session_id: localSessionId,
        charge_pattern: 'separate',
        // Fixed now so that payouts match this order even if the settings change before it is paid.
        shipping_per_seller_cents: String(SHIPPING_RULE.perSellerCents),
        shipping_free_over_cents: String(SHIPPING_RULE.freeOverCents),
        // The default. Each seller's own rate is saved with their checkout lines.
        platform_fee_rate: String(getPlatformFeeRate()),
      },
      payment_intent_data: {
        transfer_group: localSessionId,
        // Settle immediately: the default (automatic_async) leaves out the exchange rate payouts need.
        capture_method: 'automatic',
        metadata: { marketplace_checkout_session_id: localSessionId },
      },
      billing_address_collection: 'auto',
      phone_number_collection: { enabled: false },
      automatic_tax: { enabled: true, liability: { type: 'self' } },
      submit_type: 'auto',
      // Names the currency paid, which the page leaves out even if Stripe has not told us yet.
      success_url: `${appUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}&paid=${currency}`,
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
