import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryDatabaseService } from '../src/services/database.js';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (request: unknown, context: unknown) => Promise<any>>(),
  services: { current: {} as any },
  accountCreate: vi.fn(),
  accountRetrieve: vi.fn(),
  linkCreate: vi.fn(),
  productCreate: vi.fn(),
  checkoutCreate: vi.fn(),
  customerCreate: vi.fn(),
  parseNotification: vi.fn(),
  eventRetrieve: vi.fn(),
  constructEvent: vi.fn(),
  transferCreate: vi.fn(),
  transferList: vi.fn(),
  paymentIntentRetrieve: vi.fn(),
  transferRetrieve: vi.fn(),
  reversalCreate: vi.fn(),
  refundCreate: vi.fn(),
  refundList: vi.fn(),
  sessionRetrieve: vi.fn(),
  lineItemList: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock('@azure/functions', () => ({ app: {
  http: (name: string, options: any) => mocks.handlers.set(name, options.handler),
  timer: (name: string, options: any) => mocks.handlers.set(name, options.handler),
} }));
vi.mock('../src/services/email.js', () => ({ sendEmail: mocks.sendEmail }));
vi.mock('../src/services/registry.js', () => ({ getServices: () => mocks.services.current }));
vi.mock('../src/services/payments.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/services/payments.js')>(),
  getStripeClient: () => ({
    v2: { core: { accounts: { create: mocks.accountCreate, retrieve: mocks.accountRetrieve }, accountLinks: { create: mocks.linkCreate }, events: { retrieve: mocks.eventRetrieve } } },
    products: { create: mocks.productCreate, update: async () => ({}) },
    prices: { create: async () => ({ id: 'price_new' }) },
    customers: { create: mocks.customerCreate },
    checkout: { sessions: { create: mocks.checkoutCreate, retrieve: mocks.sessionRetrieve, listLineItems: mocks.lineItemList } },
    webhooks: { constructEvent: mocks.constructEvent },
    parseEventNotification: mocks.parseNotification,
    transfers: { create: mocks.transferCreate, list: mocks.transferList, retrieve: mocks.transferRetrieve, createReversal: mocks.reversalCreate },
    refunds: { create: mocks.refundCreate, list: mocks.refundList },
    paymentIntents: { retrieve: mocks.paymentIntentRetrieve },
  }),
  getPublicAppUrl: () => 'https://marketplace.example',
  getWebhookSecret: () => 'snapshot-secret',
  getConnectWebhookSecret: () => 'thin-secret',
  getPlatformFeeRate: () => 0.1,
  stripeOperation: (operation: () => unknown) => operation(),
}));

await import('../src/functions/sellerPayments.js');
await import('../src/functions/sellerProducts.js');
await import('../src/functions/checkout.js');
await import('../src/functions/stripeWebhook.js');
await import('../src/functions/refundSellerOrder.js');
await import('../src/functions/settleRejectedRefund.js');
await import('../src/functions/listSellerOrders.js');
await import('../src/functions/listOrders.js');
await import('../src/functions/checkSellerPayouts.js');
await import('../src/functions/updateSellerOrder.js');
await import('../src/functions/saveLanguage.js');
await import('../src/functions/sellerCurrency.js');
await import('../src/functions/addCartItem.js');
await import('../src/functions/updateCartItem.js');
await import('../src/functions/removeCartItem.js');
await import('../src/functions/getCart.js');
await import('../src/functions/getProduct.js');
const { sellerProductSchema } = await import('../../shared/schemas/validation.js');
const { SHIPPING_RULE, shippingBySeller, splitSellerPayouts } = await import('../src/services/payouts.js');

const sellerId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const cartId = '00000000-0000-4000-8000-000000000003';
const productId = '00000000-0000-4000-8000-000000000004';
const readyAccount = {
  id: 'acct_seller',
  configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { status: 'active' } } } } },
  requirements: { summary: { minimum_deadline: { status: 'currently_due' } } },
};

function request(body: unknown = {}, headers: Record<string, string> = {}, params: Record<string, string> = {}) {
  return {
    method: 'POST', url: 'http://localhost/api/test', query: new URLSearchParams(), params,
    headers: new Headers(headers), json: async () => body, text: async () => JSON.stringify(body),
  };
}

async function invoke(name: string, body: unknown = {}, headers: Record<string, string> = {}, params: Record<string, string> = {}) {
  return mocks.handlers.get(name)!(request(body, headers, params), { invocationId: 'test' });
}

describe('Stripe Connect integration', () => {
  let database: InMemoryDatabaseService;

  beforeEach(async () => {
    vi.clearAllMocks();
    database = new InMemoryDatabaseService();
    mocks.services.current = { database, auth: { authenticate: () => ({ id: userId, email: 'seller@example.test', role: 'seller' }) } };
    await database.create('sellers', { id: sellerId, userId, displayName: 'Maker', stripeAccountId: 'acct_seller', currency: 'usd' });
    mocks.accountRetrieve.mockResolvedValue(readyAccount);
    mocks.customerCreate.mockResolvedValue({ id: 'cus_test' });
    // Like Stripe, refuse an empty description: it has to be left out instead.
    const refuseEmpty = (description?: string) => {
      if (description === '') throw new Error('You passed an empty string for description');
    };
    mocks.checkoutCreate.mockImplementation(async ({ line_items: lines = [] }: any) => {
      lines.forEach((line: any) => refuseEmpty(line.price_data.product_data.description));
      return { id: 'cs_test', url: 'https://checkout.stripe.test/session' };
    });
    mocks.productCreate.mockImplementation(async ({ description }: any) => {
      refuseEmpty(description);
      return { id: 'prod_new' };
    });
  });

  it.each([['CA', 'ca'], ['US', 'us']])('creates a recipient account in %s and persists its mapping', async (country, stripeCountry) => {
    await database.update('sellers', sellerId, { stripeAccountId: undefined });
    mocks.accountCreate.mockResolvedValue({ id: 'acct_new' });
    mocks.linkCreate.mockResolvedValue({ url: 'https://connect.stripe.test/link' });
    const response = await invoke('createSellerPaymentOnboarding', { country });
    expect(response.status).toBe(200);
    expect(mocks.accountCreate).toHaveBeenCalledWith(expect.objectContaining({
      display_name: 'Maker', contact_email: 'seller@example.test', identity: { country: stripeCountry }, dashboard: 'express',
      configuration: {
        merchant: { capabilities: { card_payments: { requested: true } } },
        recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
      },
    }), expect.objectContaining({ idempotencyKey: `seller-account-${sellerId}-merchant-${country}` }));
    expect(mocks.accountCreate.mock.calls[0][0]).not.toHaveProperty('type');
    expect(await database.findById('sellers', sellerId)).toMatchObject({ stripeAccountId: 'acct_new', currency: country === 'CA' ? 'cad' : 'usd' });
    expect(mocks.linkCreate).toHaveBeenCalledWith(expect.objectContaining({ account: 'acct_new' }));
  });

  it.each([['cad', 'cad'], ['usd', 'usd'], ['eur', 'cad']])('prices in the new account\'s default currency %s', async (stripeCurrency, expected) => {
    await database.update('sellers', sellerId, { stripeAccountId: undefined });
    mocks.accountCreate.mockResolvedValue({ id: 'acct_new', defaults: { currency: stripeCurrency } });
    mocks.linkCreate.mockResolvedValue({ url: 'https://connect.stripe.test/link' });
    expect((await invoke('createSellerPaymentOnboarding', { country: 'CA' })).status).toBe(200);
    expect(await database.findById('sellers', sellerId)).toMatchObject({ currency: expected });
  });

  it('requires a supported country before creating an account', async () => {
    await database.update('sellers', sellerId, { stripeAccountId: undefined });
    expect((await invoke('createSellerPaymentOnboarding', {})).status).toBe(422);
    expect((await invoke('createSellerPaymentOnboarding', { country: 'FR' })).status).toBe(422);
    expect(mocks.accountCreate).not.toHaveBeenCalled();
  });

  it('continues onboarding an existing account without asking for a country', async () => {
    mocks.linkCreate.mockResolvedValue({ url: 'https://connect.stripe.test/link' });
    expect((await invoke('createSellerPaymentOnboarding', {})).status).toBe(200);
    expect(mocks.accountCreate).not.toHaveBeenCalled();
    expect(mocks.linkCreate).toHaveBeenCalledWith(expect.objectContaining({ account: 'acct_seller' }));
    // A seller's own choice of currency stays when they return to finish onboarding.
    expect(await database.findById('sellers', sellerId)).toMatchObject({ currency: 'usd' });
  });

  it('retrieves onboarding requirements directly from Stripe', async () => {
    const response = await invoke('sellerPaymentStatus');
    expect(response.jsonBody).toMatchObject({ ready: true, onboardingComplete: false, requirementsStatus: 'currently_due' });
    expect(mocks.accountRetrieve).toHaveBeenCalledWith('acct_seller', { include: ['configuration.recipient', 'requirements'] });
  });

  it('creates platform products with seller metadata and a default price', async () => {
    mocks.productCreate.mockResolvedValue({ id: 'prod_new' });
    const response = await invoke('createSellerProduct', {
      name: 'Bowl', slug: 'bowl', category: 'Home', description: 'Clay', price: 12.5, inventory: 3,
    });
    expect(response.status).toBe(201);
    expect(mocks.productCreate).toHaveBeenCalledWith(expect.objectContaining({
      default_price_data: { unit_amount: 1250, currency: 'usd' },
      metadata: expect.objectContaining({ marketplace_seller_id: sellerId, connected_account_id: 'acct_seller' }),
    }), expect.anything());
    expect(response.jsonBody.product.stripeProductId).toBe('prod_new');
  });

  it('creates a product that has no description', async () => {
    const response = await invoke('createSellerProduct', { name: 'Bowl', slug: 'bowl', category: 'Home', description: '  ', price: 12.5, inventory: 3 });
    expect(response.status).toBe(201);
    expect(response.jsonBody.product.description).toBe('');
  });

  it('lets a seller set the person to contact about their storefront, and shows it on their dashboard', async () => {
    const saved = await invoke('saveSellerContact', { contactName: ' Ana Ruiz ' });
    expect(saved.status).toBe(200);
    expect(saved.jsonBody.seller).toMatchObject({ id: sellerId, contactName: 'Ana Ruiz' });
    const dashboard = await mocks.handlers.get('listSellerOrders')!({ ...request(), method: 'GET', query: new URLSearchParams({ limit: '100' }) }, { invocationId: 'test' });
    expect(dashboard.jsonBody.storefrontContactName).toBe('Ana Ruiz');
    expect((await invoke('saveSellerContact', { contactName: '' })).jsonBody.seller.contactName).toBeNull();
  });

  describe('admin accounts', () => {
    const adminId = '00000000-0000-4000-8000-0000000000ad';
    beforeEach(async () => {
      await database.create('products', { id: productId, sellerId, name: 'Bowl', description: 'Clay', price: 20, inventory: 5, isActive: true });
      mocks.services.current.auth = { authenticate: () => ({ id: adminId, email: 'admin@example.test', role: 'admin' }) };
    });

    it.each([
      ['getCart', {}, {}],
      ['addCartItem', { productId, quantity: 1 }, {}],
      ['updateCartItem', { quantity: 2 }, { productId }],
      ['removeCartItem', {}, { productId }],
      ['createCheckoutSession', { cartId, shippingAddress: { name: 'A', line1: '1 Main', city: 'Town', region: 'CA', postalCode: '90001', country: 'US' } }, {}],
    ])('cannot shop: %s says so, and no cart is made', async (name, body, params) => {
      const response = await invoke(name, body, {}, params);
      expect(response.status).toBe(403);
      expect(response.jsonBody.error.message).toBe('Admin accounts cannot buy. Sign in with a customer account to shop.');
      expect(await database.findOne('carts', { userId: adminId })).toBeNull();
      expect(mocks.checkoutCreate).not.toHaveBeenCalled();
    });

    it('leaves shopping to customer and seller accounts', async () => {
      mocks.services.current.auth = { authenticate: () => ({ id: userId, email: 'seller@example.test', role: 'seller' }) };
      expect((await invoke('addCartItem', { productId, quantity: 1 })).status).toBe(200);
    });
  });

  describe('pictures', () => {
    const bowl = { name: 'Bowl', slug: 'bowl', category: 'Home', description: 'Clay', price: 12.5, inventory: 3 };

    it('keeps up to four, in order, the first filled box becoming the main one', async () => {
      const response = await invoke('createSellerProduct', { ...bowl, imageUrl: '', extraImageUrls: ['https://img.example/a.jpg', '', ' https://img.example/b.jpg '] });
      expect(response.status).toBe(201);
      expect(response.jsonBody.product).toMatchObject({ imageUrl: 'https://img.example/a.jpg', extraImageUrls: ['https://img.example/b.jpg'] });
      const id = response.jsonBody.product.id;
      const four = { ...bowl, imageUrl: 'https://img.example/1.jpg', extraImageUrls: ['https://img.example/2.jpg', 'https://img.example/3.jpg', 'https://img.example/4.jpg'] };
      expect((await invoke('updateSellerProduct', four, {}, { id })).jsonBody.product).toMatchObject({ imageUrl: four.imageUrl, extraImageUrls: four.extraImageUrls });
      expect(await database.findById('products', id)).toMatchObject({ imageUrl: four.imageUrl, extraImageUrls: four.extraImageUrls });
      const none = (await invoke('updateSellerProduct', { ...bowl, imageUrl: '', extraImageUrls: ['', ''] }, {}, { id })).jsonBody.product;
      expect(none.imageUrl).toBeFalsy();
      expect(none.extraImageUrls).toEqual([]);
    });

    it('saves a product sent with only a main picture, as older pages send it', async () => {
      const response = await invoke('createSellerProduct', { ...bowl, imageUrl: 'https://img.example/a.jpg' });
      expect(response.jsonBody.product).toMatchObject({ imageUrl: 'https://img.example/a.jpg', extraImageUrls: [] });
    });

    it.each([
      ['five pictures', { extraImageUrls: ['https://a.example/1', 'https://a.example/2', 'https://a.example/3', 'https://a.example/4'] }],
      ['an address that is not a link', { extraImageUrls: ['not a link'] }],
      ['a list that is not a list', { extraImageUrls: 'https://a.example/1' }],
    ])('refuses %s', async (_, pictures) => {
      const response = await invoke('createSellerProduct', { ...bowl, imageUrl: 'https://img.example/a.jpg', ...pictures });
      expect(response.status).toBe(422);
      expect(mocks.productCreate).not.toHaveBeenCalled();
    });
  });

  describe('multi-seller checkout', () => {
    const otherSellerId = '00000000-0000-4000-8000-000000000005';
    const otherProductId = '00000000-0000-4000-8000-000000000006';
    const body = { cartId, shippingAddress: { name: 'Buyer', line1: '1 Main', city: 'Town', region: 'CA', postalCode: '90001', country: 'US' } };
    const settled = { id: 'ch_test', balance_transaction: { currency: 'cad', exchange_rate: 1.44085 } };

    beforeEach(async () => {
      await database.create('carts', { id: cartId, userId });
      await database.create('products', { id: productId, sellerId, name: 'Bowl', description: 'Clay', price: 20, inventory: 5, isActive: true });
      await database.create('cartItems', { id: 'item-1', cartId, productId, quantity: 1 });
      await database.create('sellers', { id: otherSellerId, userId: 'other', displayName: 'Other', stripeAccountId: 'acct_other', currency: 'usd' });
      await database.create('products', { id: otherProductId, sellerId: otherSellerId, name: 'Cup', description: '', price: 10, inventory: 5, isActive: true });
      await database.create('cartItems', { id: 'item-2', cartId, productId: otherProductId, quantity: 2 });
      mocks.paymentIntentRetrieve.mockResolvedValue({ latest_charge: settled });
      mocks.transferList.mockResolvedValue({ data: [] });
      let count = 0;
      mocks.transferCreate.mockImplementation(async () => ({ id: `tr_${count += 1}` }));
    });

    async function deliver(type = 'checkout.session.completed', paymentStatus = 'paid') {
      const { metadata } = mocks.checkoutCreate.mock.calls[0][0];
      mocks.constructEvent.mockReturnValue({ id: 'evt_1', type, data: { object: { id: 'cs_test', payment_status: paymentStatus, payment_intent: 'pi_test', metadata } } });
      return invoke('stripeWebhook', {}, { 'stripe-signature': 'signed' });
    }

    describe('for a checkout it has no record of', () => {
      const deliverUnknown = (successUrl: string | null) => {
        mocks.constructEvent.mockReturnValue({ id: 'evt_1', type: 'checkout.session.completed', data: { object: {
          id: 'cs_unknown', payment_status: 'paid', payment_intent: 'pi_test', success_url: successUrl, metadata: {},
        } } });
        return invoke('stripeWebhook', {}, { 'stripe-signature': 'signed' });
      };

      it.each([
        ['another site', 'http://127.0.0.1:5173/checkout/success'],
        ['a lookalike address', 'https://marketplace.example.other.test/checkout/success'],
        ['outside the marketplace', null],
      ])('accepts and ignores a payment from %s', async (_, successUrl) => {
        const response = await deliverUnknown(successUrl);
        expect(response).toMatchObject({ status: 200, jsonBody: { received: true, handled: false } });
        expect(await database.findAll('orders')).toHaveLength(0);
        expect(mocks.transferCreate).not.toHaveBeenCalled();
      });

      it('still fails when the payment came from this site, so that Stripe retries', async () => {
        expect((await deliverUnknown('https://marketplace.example/checkout/success')).status).toBe(404);
      });
    });

    describe('with a seller in Canadian dollars', () => {
      beforeEach(async () => {
        await database.update('sellers', otherSellerId, { currency: 'cad' });
      });

      const deliverIn = (currency: string, call = 0) => {
        const { metadata } = mocks.checkoutCreate.mock.calls[call][0];
        mocks.constructEvent.mockReturnValue({ id: `evt_${call}`, type: 'checkout.session.completed', data: { object: { id: 'cs_test', payment_status: 'paid', payment_intent: 'pi_test', currency, metadata } } });
        return invoke('stripeWebhook', {}, { 'stripe-signature': 'signed' });
      };

      it('lets a seller choose the currency, and shows it with their products', async () => {
        expect((await invoke('saveSellerCurrency', { currency: 'eur' })).status).toBe(422);
        expect((await invoke('saveSellerCurrency', { currency: 'cad' })).jsonBody.seller).toMatchObject({ id: sellerId, currency: 'cad' });
        const cart = (await invoke('getCart')).jsonBody.cart;
        expect(cart.items.map((item: any) => [item.product.name, item.product.currency])).toEqual([['Bowl', 'cad'], ['Cup', 'cad']]);
        expect((await invoke('listSellerOrders')).jsonBody.storefrontCurrency).toBe('cad');
      });

      it('asks which currency to pay first, and charges only that one', async () => {
        const mixed = await invoke('createCheckoutSession', body);
        expect(mixed.status).toBe(422);
        expect(mixed.jsonBody.error.message).toBe('Your cart has items in more than one currency. Choose which to pay for first.');
        expect(mocks.checkoutCreate).not.toHaveBeenCalled();

        expect((await invoke('createCheckoutSession', { ...body, currency: 'cad' })).status).toBe(201);
        const session = mocks.checkoutCreate.mock.calls[0][0];
        expect(session.line_items.map((line: any) => [line.price_data.product_data.name, line.price_data.currency, line.price_data.unit_amount]))
          .toEqual([['Cup', 'cad', 1000], ['Shipping', 'cad', 600]]);
        expect(await database.findAll('checkoutSessions')).toEqual([expect.objectContaining({ currency: 'cad' })]);
      });

      it('saves the paid order in its currency and leaves the other currency in the cart', async () => {
        await invoke('createCheckoutSession', { ...body, currency: 'cad' });
        expect((await deliverIn('cad')).jsonBody).toMatchObject({ fulfilled: true });
        expect(await database.findAll('orders')).toEqual([expect.objectContaining({ sellerId: otherSellerId, currency: 'cad', total: 20 })]);
        const left = (await invoke('getCart')).jsonBody.cart.items;
        expect(left.map((item: any) => [item.product.name, item.product.currency])).toEqual([['Bowl', 'usd']]);

        // The rest is one currency, so it needs no choice.
        expect((await invoke('createCheckoutSession', body)).status).toBe(201);
        expect(mocks.checkoutCreate.mock.calls[1][0].line_items.map((line: any) => [line.price_data.product_data.name, line.price_data.currency]))
          .toEqual([['Bowl', 'usd'], ['Shipping', 'usd']]);
      });

      it('refuses a currency the cart has nothing in', async () => {
        await database.update('sellers', otherSellerId, { currency: 'usd' });
        const response = await invoke('createCheckoutSession', { ...body, currency: 'cad' });
        expect(response.status).toBe(422);
        expect(response.jsonBody.error.message).toBe('Your cart has nothing priced in that currency');
      });
    });

    it('charges the platform once for every seller in the cart', async () => {
      const response = await invoke('createCheckoutSession', body);
      expect(response.jsonBody.url).toBe('https://checkout.stripe.test/session');
      expect(mocks.checkoutCreate).toHaveBeenCalledTimes(1);
      const session = mocks.checkoutCreate.mock.calls[0][0];
      expect(session.payment_intent_data).not.toHaveProperty('transfer_data');
      expect(session.payment_intent_data).not.toHaveProperty('application_fee_amount');
      expect(session.payment_intent_data).toMatchObject({ transfer_group: response.jsonBody.checkoutSessionId, capture_method: 'automatic' });
      expect(session.metadata).toMatchObject({ charge_pattern: 'separate', shipping_per_seller_cents: '600', shipping_free_over_cents: '5000', platform_fee_rate: '0.1' });
      expect(session.automatic_tax).toEqual({ enabled: true, liability: { type: 'self' } });
      expect(session.line_items.map((line: any) => [line.price_data.product_data.name, line.quantity, line.price_data.unit_amount]))
        .toEqual([['Bowl', 1, 2000], ['Cup', 2, 1000], ['Shipping from Maker', 1, 600], ['Shipping from Other', 1, 600]]);
      expect(mocks.customerCreate).toHaveBeenCalledWith(expect.objectContaining({
        shipping: { name: 'Buyer', address: expect.objectContaining({ line1: '1 Main', state: 'CA', postal_code: '90001', country: 'US' }) },
        tax: { validate_location: 'immediately' },
      }));
    });

    it('leaves out the description of a product that has none', async () => {
      expect((await invoke('createCheckoutSession', body)).status).toBe(201);
      const [bowl, cup] = mocks.checkoutCreate.mock.calls[0][0].line_items.map((line: any) => line.price_data.product_data.description);
      expect(bowl).toBe('Clay');
      expect(cup).toBeUndefined();
    });

    it('describes a product by its short description when it has one', async () => {
      await database.update('products', productId, { shortDescription: 'Holds soup' });
      expect((await invoke('createCheckoutSession', body)).status).toBe(201);
      expect(mocks.checkoutCreate.mock.calls[0][0].line_items[0].price_data.product_data.description).toBe('Holds soup');
    });

    it('names the seller who cannot be paid and charges nobody', async () => {
      mocks.accountRetrieve.mockImplementation(async (id: string) => (id === 'acct_other' ? { configuration: {} } : readyAccount));
      const response = await invoke('createCheckoutSession', body);
      expect(response.status).toBe(402);
      expect(response.jsonBody.error.message).toContain('Other is not yet ready');
      expect(mocks.customerCreate).not.toHaveBeenCalled();
      expect(mocks.checkoutCreate).not.toHaveBeenCalled();
      expect(await database.count('checkoutSessions')).toBe(0);
    });

    it('pays each seller the fee set for them when the buyer checked out, not a later one', async () => {
      await database.update('sellers', otherSellerId, { feeRate: 0.05 });
      const { checkoutSessionId } = (await invoke('createCheckoutSession', body)).jsonBody;
      const saved = await database.findAll<any>('checkoutSessionItems', { filter: { checkoutSessionId } });
      expect(saved.map(({ sellerId, feeRate }: any) => [sellerId, feeRate]).sort()).toEqual([[otherSellerId, 0.05], [sellerId, 0.1]].sort());
      // Changed after the buyer checked out, so it is for the next order.
      await database.update('sellers', otherSellerId, { feeRate: 0.3 });
      expect((await deliver()).jsonBody).toMatchObject({ fulfilled: true });
      // Maker: $20 - 10% + $6 = $24.00, or C$34.58. Other: $20 - 5% + $6 = $25.00, or C$36.02, at 1.44085.
      const amounts = Object.fromEntries(mocks.transferCreate.mock.calls.map(([params]: any) => [params.destination, params.amount]));
      expect(amounts).toEqual({ acct_seller: 3458, acct_other: 3602 });
    });

    it('pays each seller from the charge in its settlement currency', async () => {
      const { checkoutSessionId } = (await invoke('createCheckoutSession', body)).jsonBody;
      expect((await deliver()).jsonBody).toMatchObject({ fulfilled: true });
      // Each seller: $20 products - $2 fee + $6 for their own shipping = $24.00, or C$34.58 at 1.44085.
      expect(mocks.transferCreate).toHaveBeenCalledTimes(2);
      for (const [seller, account] of [[sellerId, 'acct_seller'], [otherSellerId, 'acct_other']]) {
        expect(mocks.transferCreate).toHaveBeenCalledWith(expect.objectContaining({
          amount: 3458, currency: 'cad', destination: account, source_transaction: 'ch_test', transfer_group: checkoutSessionId,
        }), { idempotencyKey: `checkout-${checkoutSessionId}-seller-${seller}` });
      }
      const orders = await database.findAll<any>('orders');
      expect(orders).toHaveLength(2);
      expect(orders.every((order) => order.payoutStatus === 'transferred' && order.stripeTransferId && order.total === 20)).toBe(true);
      expect(await database.count('cartItems')).toBe(0);
    });

    describe('confirming the order to the buyer', () => {
      const sent = () => mocks.sendEmail.mock.calls.map(([message]) => message);
      // Bowl $20 from Maker, two Cups at $10 from Other, $6 shipping from each, and tax on top.
      const deliverPaid = () => {
        const { metadata } = mocks.checkoutCreate.mock.calls[0][0];
        mocks.constructEvent.mockReturnValue({ id: 'evt_1', type: 'checkout.session.completed', data: { object: {
          id: 'cs_test', payment_status: 'paid', payment_intent: 'pi_test', currency: 'usd', metadata,
          amount_subtotal: 5200, amount_total: 5720, total_details: { amount_tax: 520, amount_shipping: 0, amount_discount: 0 },
        } } });
        return invoke('stripeWebhook', {}, { 'stripe-signature': 'signed' });
      };

      beforeEach(async () => {
        await database.create('users', { id: userId, email: 'buyer@example.test', displayName: 'Buyer' });
        mocks.sendEmail.mockReset().mockResolvedValue(true);
      });

      it('emails the buyer what they bought from each maker, what they paid and where it is going, once', async () => {
        await invoke('createCheckoutSession', body);
        expect((await deliverPaid()).jsonBody.fulfilled).toBe(true);
        expect((await deliverPaid()).jsonBody.duplicate).toBe(true);
        expect(sent()).toHaveLength(1);
        const [email] = sent();
        expect(email).toMatchObject({ to: ['buyer@example.test'], subject: 'Your Hearth & Hand order is confirmed' });
        const orders = await database.findAll<any>('orders');
        const reference = (seller: string) => orders.find((order) => order.sellerId === seller).id.slice(0, 8);
        expect(email.text).toContain(`From Maker (order ${reference(sellerId)})\n  Bowl × 1: US$20.00`);
        expect(email.text).toContain(`From Other (order ${reference(otherSellerId)})\n  Cup × 2: US$20.00`);
        expect(email.text).toContain('Items: US$40.00\nShipping: US$12.00\nTax: US$5.20\nTotal paid: US$57.20');
        expect(email.text).toContain('Shipping to:\nBuyer\n1 Main\nTown, CA 90001\nUnited States');
        expect(email.text).toContain('See your orders:\nhttps://marketplace.example/orders');
      });

      it('writes to a buyer who reads the site in French in French', async () => {
        await database.update('users', userId, { language: 'fr' });
        await invoke('createCheckoutSession', body);
        await deliverPaid();
        expect(sent()[0].subject).toBe('Votre commande Hearth & Hand est confirmée');
        expect(sent()[0].text.replace(/[\u00a0\u202f]/g, ' ')).toContain('Total payé : 57,20 $ US');
      });

      it('does not email before the payment has gone through', async () => {
        await invoke('createCheckoutSession', body);
        await deliver('checkout.session.completed', 'unpaid');
        await deliver('checkout.session.async_payment_failed', 'unpaid');
        expect(mocks.sendEmail).not.toHaveBeenCalled();
      });

      it('keeps the orders and pays the sellers when the email cannot be sent', async () => {
        mocks.sendEmail.mockRejectedValue(new Error('email is down'));
        await invoke('createCheckoutSession', body);
        expect((await deliverPaid()).jsonBody.fulfilled).toBe(true);
        expect(await database.count('orders')).toBe(2);
        expect(mocks.transferCreate).toHaveBeenCalledTimes(2);
      });
    });

    it('waits for delayed payments, and does not pay twice when an event is repeated', async () => {
      await invoke('createCheckoutSession', body);
      expect((await deliver('checkout.session.completed', 'unpaid')).jsonBody.fulfilled).toBe(false);
      expect(await database.count('orders')).toBe(0);
      expect((await deliver('checkout.session.async_payment_succeeded')).jsonBody.fulfilled).toBe(true);
      expect((await deliver()).jsonBody.duplicate).toBe(true);
      expect(await database.count('orders')).toBe(2);
      expect(mocks.transferCreate).toHaveBeenCalledTimes(2);
    });

    it('keeps the orders and retries only the seller whose payout failed', async () => {
      await invoke('createCheckoutSession', body);
      mocks.transferCreate.mockImplementation(async (params: any) => {
        if (params.destination === 'acct_seller') throw new Error('account problem');
        return { id: 'tr_other' };
      });
      expect((await deliver()).status).toBe(500);
      const statuses = async () => Object.fromEntries((await database.findAll<any>('orders')).map((order) => [order.sellerId, order.payoutStatus]));
      expect(await statuses()).toEqual({ [sellerId]: 'pending', [otherSellerId]: 'transferred' });
      mocks.transferCreate.mockClear();
      mocks.transferCreate.mockResolvedValue({ id: 'tr_retry' });
      expect((await deliver()).status).toBe(200);
      expect(mocks.transferCreate).toHaveBeenCalledTimes(1);
      expect(await statuses()).toEqual({ [sellerId]: 'transferred', [otherSellerId]: 'transferred' });
      expect(await database.count('orders')).toBe(2);
    });

    it('reuses a transfer that an earlier attempt made but did not record', async () => {
      await invoke('createCheckoutSession', body);
      mocks.transferList.mockResolvedValue({ data: [{ id: 'tr_earlier', metadata: { marketplace_seller_id: sellerId } }] });
      await deliver();
      expect(mocks.transferCreate).toHaveBeenCalledTimes(1);
      expect(await database.findOne('orders', { sellerId })).toMatchObject({ payoutStatus: 'transferred', stripeTransferId: 'tr_earlier' });
    });

    it('saves the orders and asks for a retry when the charge has not settled', async () => {
      await invoke('createCheckoutSession', body);
      mocks.paymentIntentRetrieve.mockResolvedValueOnce({ latest_charge: { id: 'ch_test', balance_transaction: null } });
      expect((await deliver()).status).toBe(500);
      expect(await database.count('orders')).toBe(2);
      expect(mocks.transferCreate).not.toHaveBeenCalled();
      expect((await deliver()).status).toBe(200);
      expect(mocks.transferCreate).toHaveBeenCalledTimes(2);
    });

    describe('stuck payouts', () => {
      const check = () => mocks.handlers.get('checkSellerPayouts')!({}, {});
      const order = () => database.findOne<any>('orders', { sellerId });
      const emails = () => mocks.sendEmail.mock.calls.map(([message]) => message);
      const failFor = (account: string) => mocks.transferCreate.mockImplementation(async (params: any) => {
        if (params.destination === account) throw new Error('Your destination account needs to have transfers enabled');
        return { id: 'tr_ok' };
      });

      beforeEach(async () => {
        mocks.sendEmail.mockReset();
        mocks.sendEmail.mockResolvedValue(true);
        await database.create('adminUsers', { id: 'admin-1', email: 'one@example.test' });
        await invoke('createCheckoutSession', body);
        failFor('acct_seller');
        await deliver();
        mocks.sessionRetrieve.mockResolvedValue({ id: 'cs_test', metadata: mocks.checkoutCreate.mock.calls[0][0].metadata });
        await database.update('orders', (await order()).id, { createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString() });
        mocks.transferCreate.mockClear();
      });

      it('pays a seller whose problem is fixed, and emails nobody', async () => {
        mocks.transferCreate.mockResolvedValue({ id: 'tr_late' });
        await check();
        // $20 product - $2 fee + $6 shipping, at 1.44085, as agreed at checkout.
        expect(mocks.transferCreate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ amount: 3458, destination: 'acct_seller' }), expect.anything());
        expect(await order()).toMatchObject({ payoutStatus: 'transferred', stripeTransferId: 'tr_late' });
        expect(emails()).toHaveLength(0);
      });

      it('emails admins who is still unpaid, how much and why, every day until it is fixed', async () => {
        await check();
        await check();
        expect(emails()).toHaveLength(2);
        expect(emails()[0]).toMatchObject({ to: ['one@example.test'], subject: '1 seller payout is stuck' });
        for (const text of ['Seller: Maker', (await order()).id, 'Owed: US$24.00', 'needs to have transfers enabled']) expect(emails()[0].text).toContain(text);
        expect(emails()[0].text).not.toContain('Other');
        expect((await order()).payoutStatus).toBe('pending');
      });

      it('writes to each admin in their own language, and still sends one if the other fails', async () => {
        await database.create('adminUsers', { id: 'admin-2', email: 'deux@example.test', language: 'fr' });
        mocks.sendEmail.mockRejectedValueOnce(new Error('email is down'));
        await check();
        expect(emails().map(({ to, subject }) => [to, subject])).toEqual([
          [['one@example.test'], '1 seller payout is stuck'], [['deux@example.test'], '1 versement à un vendeur est bloqué'],
        ]);
        expect(emails()[1].text).toContain('Montant dû\u00a0: 24,00\u00a0$\u00a0US');
      });

      it('gives new orders time to be paid the usual way', async () => {
        await database.update('orders', (await order()).id, { createdAt: new Date().toISOString() });
        // The in-memory database keeps createdAt, so this order is now a few milliseconds old.
        await check();
        expect(mocks.transferCreate).not.toHaveBeenCalled();
        expect(emails()).toHaveLength(0);
      });

      it('ignores orders from another Stripe account', async () => {
        mocks.sessionRetrieve.mockRejectedValue(Object.assign(new Error('No such checkout.session: cs_test'), { code: 'resource_missing' }));
        await check();
        expect(mocks.transferCreate).not.toHaveBeenCalled();
        expect(emails()).toHaveLength(0);
      });

      it('reports the rest when Stripe cannot be reached for one', async () => {
        mocks.sessionRetrieve.mockRejectedValue(new Error('connection lost'));
        await check();
        expect(emails()[0].text).toContain('Reason: connection lost');
      });

      it('does not pay a seller after the buyer was refunded in Stripe', async () => {
        mocks.transferCreate.mockResolvedValue({ id: 'tr_wrong' });
        mocks.paymentIntentRetrieve.mockResolvedValue({ latest_charge: { ...settled, refunded: true } });
        await check();
        expect(mocks.transferCreate).not.toHaveBeenCalled();
        expect((await order()).payoutStatus).toBe('not_required');
        expect(emails()).toHaveLength(0);
      });

      it('holds the payout, and says so, while the payment is disputed', async () => {
        mocks.transferCreate.mockResolvedValue({ id: 'tr_wrong' });
        mocks.paymentIntentRetrieve.mockResolvedValue({ latest_charge: { ...settled, disputed: true } });
        await check();
        expect(mocks.transferCreate).not.toHaveBeenCalled();
        expect(emails()[0].text).toContain('disputed');
      });
    });

    describe('refunds', () => {
      let orderId: string;
      let transfers: any[];
      let refunds: any[];

      const asSeller = () => { mocks.services.current.auth = { authenticate: () => ({ id: userId, email: 'seller@example.test', role: 'seller' }) }; };
      const asAdmin = () => { mocks.services.current.auth = { authenticate: () => ({ id: 'admin', email: 'admin@example.test', role: 'admin' }) }; };
      const refund = (id = orderId) => invoke('refundSellerOrder', {}, {}, { id });
      const cancel = (id = orderId) => invoke('cancelRefundRequest', {}, {}, { id });
      const order = (id = orderId) => database.findById<any>('orders', id);
      const stock = async () => (await database.findById<any>('products', productId)).inventory;

      beforeEach(async () => {
        await invoke('createCheckoutSession', body);
        transfers = [];
        refunds = [];
        mocks.transferCreate.mockImplementation(async (params: any) => {
          const transfer = { ...params, id: `tr_${params.destination}`, reversed: false };
          transfers.push(transfer);
          return transfer;
        });
        mocks.transferList.mockImplementation(async () => ({ data: transfers }));
        mocks.transferRetrieve.mockImplementation(async (id: string) => transfers.find((item) => item.id === id));
        mocks.reversalCreate.mockImplementation(async (id: string) => { transfers.find((item) => item.id === id).reversed = true; });
        mocks.refundList.mockImplementation(() => refunds);
        mocks.refundCreate.mockImplementation(async (params: any) => {
          const created = { ...params, id: `re_${refunds.length + 1}`, status: 'succeeded' };
          refunds.push(created);
          return created;
        });
        const line = (seller: string, amount: number) => ({ amount_total: amount, price: { product: { metadata: { marketplace_seller_id: seller } } } });
        mocks.lineItemList.mockReturnValue([line(sellerId, 2260), line(otherSellerId, 2260), line(sellerId, 678), line(otherSellerId, 678)]);
        mocks.sessionRetrieve.mockResolvedValue({ id: 'cs_test', metadata: { charge_pattern: 'separate' } });
        mocks.paymentIntentRetrieve.mockResolvedValue({ latest_charge: { ...settled, amount: 5876, amount_refunded: 0, disputed: false } });
        await deliver();
        orderId = (await database.findOne<any>('orders', { sellerId })).id;
        asAdmin();
      });

      it('takes back only that seller’s payout and returns what the buyer paid for the order', async () => {
        expect(await stock()).toBe(4);
        const response = await refund();
        expect(response.status).toBe(200);
        expect(mocks.reversalCreate).toHaveBeenCalledExactlyOnceWith('tr_acct_seller');
        // $20 product + $6 shipping, each with 13% tax.
        expect(mocks.refundCreate).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ charge: 'ch_test', amount: 2938 }), { idempotencyKey: `order-${orderId}-refund-0` },
        );
        expect(mocks.reversalCreate.mock.invocationCallOrder[0]).toBeLessThan(mocks.refundCreate.mock.invocationCallOrder[0]);
        expect(response.jsonBody.order).toMatchObject({ paymentStatus: 'refunded', payoutStatus: 'reversed', status: 'cancelled', refundedTotal: 29.38, stripeRefundId: 're_1' });
        expect(await stock()).toBe(5);
        expect(await database.findOne('orders', { sellerId: otherSellerId })).toMatchObject({ paymentStatus: 'paid', payoutStatus: 'transferred', status: 'processing' });
        // Asking again changes nothing.
        expect((await refund()).status).toBe(200);
        expect(mocks.refundCreate).toHaveBeenCalledTimes(1);
        expect(await stock()).toBe(5);
      });

      it('waits for an admin to approve a refund the seller asks for', async () => {
        asSeller();
        const response = await refund();
        expect(response.status).toBe(202);
        const { refundRequestedAt } = response.jsonBody.order;
        expect(refundRequestedAt).toBeTruthy();
        expect((await refund()).jsonBody.order.refundRequestedAt).toBe(refundRequestedAt);
        expect(await order()).toMatchObject({ paymentStatus: 'paid', payoutStatus: 'transferred', status: 'processing' });
        expect(mocks.reversalCreate).not.toHaveBeenCalled();
        expect(mocks.refundCreate).not.toHaveBeenCalled();
        asAdmin();
        expect((await refund()).jsonBody.order.paymentStatus).toBe('refunded');
        expect((await cancel()).status).toBe(409);
      });

      it('emails admins about a request, and the seller about the decision', async () => {
        await database.create('users', { id: userId, email: 'maker@example.test' });
        await database.create('adminUsers', { id: 'admin-1', email: 'one@example.test' });
        await database.create('adminUsers', { id: 'admin-2', email: 'two@example.test' });
        const sent = () => mocks.sendEmail.mock.calls.map(([message]) => message);
        asSeller();
        await refund();
        await refund();
        expect(sent()).toEqual([expect.objectContaining({ to: ['one@example.test', 'two@example.test'], subject: `Refund request for order ${orderId.slice(0, 8)}` })]);
        expect(sent()[0].text).toContain('Maker has asked');
        expect(sent()[0].text).toContain('Bowl × 1');
        expect(sent()[0].text).toContain('https://marketplace.example/seller/dashboard?view=orders');
        asAdmin();
        await cancel();
        expect(sent()[1]).toMatchObject({ to: ['maker@example.test'], subject: expect.stringContaining('declined') });
        await refund();
        await refund();
        expect(sent()).toHaveLength(3);
        expect(sent()[2]).toMatchObject({ to: ['maker@example.test'], subject: expect.stringContaining('was refunded') });
        expect(sent()[2].text).toContain('$29.38');
        expect(sent()[2].text).toContain('payout for this order was taken back');
      });

      it('does not email anyone when the seller withdraws, or when a refund does not go through', async () => {
        await database.create('users', { id: userId, email: 'maker@example.test' });
        asSeller();
        await refund();
        mocks.sendEmail.mockClear();
        await cancel();
        asAdmin();
        mocks.reversalCreate.mockRejectedValueOnce(Object.assign(new Error('insufficient funds'), { type: 'StripeInvalidRequestError' }));
        expect((await refund()).status).toBe(409);
        expect(mocks.sendEmail).not.toHaveBeenCalled();
      });

      it('emails a French-speaking seller in French', async () => {
        await database.create('users', { id: userId, email: 'maker@example.test', role: 'seller' });
        asSeller();
        expect((await invoke('saveLanguage', { language: 'fr' })).jsonBody).toEqual({ language: 'fr' });
        await refund();
        asAdmin();
        mocks.sendEmail.mockClear();
        await cancel();
        expect(mocks.sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: ['maker@example.test'], subject: `Demande de remboursement refusée pour la commande ${orderId.slice(0, 8)}` }));
      });

      it('saves an admin’s language, and accepts only languages the site has', async () => {
        await database.create('adminUsers', { id: 'admin-1', email: 'one@example.test' });
        asAdmin();
        const { id } = mocks.services.current.auth.authenticate();
        await database.create('adminUsers', { id, email: 'me@example.test' });
        expect((await invoke('saveLanguage', { language: 'fr' })).status).toBe(200);
        expect(await database.findById('adminUsers', id)).toMatchObject({ language: 'fr' });
        expect((await invoke('saveLanguage', { language: 'es' })).status).toBe(422);
      });

      it('still records and makes refunds when email is down', async () => {
        await database.create('users', { id: userId, email: 'maker@example.test' });
        await database.create('adminUsers', { id: 'admin-1', email: 'one@example.test' });
        mocks.sendEmail.mockRejectedValue(new Error('email is down'));
        asSeller();
        expect((await refund()).status).toBe(202);
        asAdmin();
        expect((await refund()).jsonBody.order.paymentStatus).toBe('refunded');
        expect(mocks.sendEmail).toHaveBeenCalledTimes(2);
        expect(mocks.refundCreate).toHaveBeenCalledTimes(1);
      });

      it('never lets a seller move money, whatever state the refund is in', async () => {
        asSeller();
        for (const paymentStatus of ['refunding', 'refund_failed', 'refunded']) {
          await database.update('orders', orderId, { paymentStatus });
          expect((await refund()).status).toBe(409);
        }
        expect(mocks.reversalCreate).not.toHaveBeenCalled();
        expect(mocks.refundCreate).not.toHaveBeenCalled();
      });

      it('lets an admin decline a request, or the seller withdraw it', async () => {
        for (const canceller of [asAdmin, asSeller]) {
          asSeller();
          await refund();
          canceller();
          expect((await cancel()).status).toBe(200);
          expect((await order()).refundRequestedAt).toBeFalsy();
          expect((await cancel()).status).toBe(409);
        }
        expect(mocks.refundCreate).not.toHaveBeenCalled();
      });

      it('keeps sellers away from the orders of other sellers', async () => {
        asSeller();
        const other = (await database.findOne<any>('orders', { sellerId: otherSellerId })).id;
        expect((await refund(other)).status).toBe(403);
        await database.update('orders', other, { refundRequestedAt: 'yes' });
        expect((await cancel(other)).status).toBe(403);
      });

      it('shows admins waiting requests first, and never shows them to the buyer', async () => {
        const older = (await database.findAll<any>('orders', { orderBy: 'createdAt', orderDirection: 'desc' })).at(-1).id;
        await database.update('orders', older, { refundRequestedAt: 'yes' });
        const listed = (await invoke('listSellerOrders')).jsonBody.items;
        expect(listed[0]).toMatchObject({ id: older, refundRequestedAt: 'yes', sellerName: expect.stringMatching(/Maker|Other/) });
        asSeller();
        const bought = (await invoke('listOrders')).jsonBody.items;
        expect(bought).toHaveLength(2);
        expect(bought.every((item: any) => item.refundRequestedAt === undefined)).toBe(true);
      });

      it('refunds nobody when the seller’s balance is too low, and works later', async () => {
        mocks.reversalCreate.mockRejectedValueOnce(Object.assign(new Error('insufficient funds'), { type: 'StripeInvalidRequestError' }));
        const response = await refund();
        expect(response.status).toBe(409);
        expect(response.jsonBody.error.message).toContain('balance');
        expect(mocks.refundCreate).not.toHaveBeenCalled();
        expect(await order()).toMatchObject({ paymentStatus: 'paid', payoutStatus: 'transferred' });
        expect((await refund()).status).toBe(200);
      });

      it('finishes a refund that stopped after the payout was taken back', async () => {
        mocks.refundCreate.mockRejectedValueOnce(new Error('connection lost'));
        expect((await refund()).status).toBe(500);
        expect(await order()).toMatchObject({ paymentStatus: 'refunding', status: 'processing' });
        expect((await refund()).jsonBody.order.paymentStatus).toBe('refunded');
        expect(mocks.reversalCreate).toHaveBeenCalledTimes(1);
        expect(mocks.refundCreate.mock.calls.map(([, options]) => options.idempotencyKey)).toEqual(Array(2).fill(`order-${orderId}-refund-0`));
      });

      it('records a refund that Stripe made but we did not save', async () => {
        refunds.push({ id: 're_lost', amount: 2938, status: 'succeeded', metadata: { marketplace_order_id: orderId } });
        expect((await refund()).jsonBody.order).toMatchObject({ paymentStatus: 'refunded', stripeRefundId: 're_lost' });
        expect(mocks.refundCreate).not.toHaveBeenCalled();
      });

      it('closes a reopened order again if Stripe says its refund went through', async () => {
        await refund();
        await database.update('orders', orderId, { paymentStatus: 'refunding' });
        // PostgreSQL rejects a second row with the same ID.
        const create = vi.spyOn(database, 'create');
        expect((await refund()).jsonBody.order.paymentStatus).toBe('refunded');
        expect(create).not.toHaveBeenCalled();
        expect(mocks.refundCreate).toHaveBeenCalledTimes(1);
        expect(await stock()).toBe(5);
      });

      it.each([
        ['disputed', { disputed: true }, 'disputed'],
        ['already refunded in Stripe', { amount_refunded: 4000 }, 'partly refunded'],
      ])('leaves the seller’s payout alone when the payment is %s', async (_, change, message) => {
        mocks.paymentIntentRetrieve.mockResolvedValue({ latest_charge: { ...settled, amount: 5876, amount_refunded: 0, disputed: false, ...change } });
        const response = await refund();
        expect(response.status).toBe(409);
        expect(response.jsonBody.error.message).toContain(message);
        expect(mocks.reversalCreate).not.toHaveBeenCalled();
        expect((await order()).paymentStatus).toBe('paid');
      });

      it('explains an order paid through another Stripe account', async () => {
        mocks.sessionRetrieve.mockRejectedValue(Object.assign(new Error('No such checkout.session: cs_test'), { code: 'resource_missing' }));
        const response = await refund();
        expect(response.status).toBe(409);
        expect(response.jsonBody.error.message).toContain('different Stripe account');
      });

      it('sends orders from the older checkout to Stripe', async () => {
        mocks.sessionRetrieve.mockResolvedValue({ id: 'cs_test', metadata: { charge_pattern: 'destination' } });
        expect((await refund()).status).toBe(409);
        expect(mocks.refundCreate).not.toHaveBeenCalled();
      });

      it('refunds an unpaid seller’s order, and a repeated event does not pay them afterwards', async () => {
        await database.update('orders', orderId, { payoutStatus: 'pending', stripeTransferId: undefined });
        transfers = transfers.filter((item) => item.destination !== 'acct_seller');
        expect((await refund()).jsonBody.order).toMatchObject({ paymentStatus: 'refunded', payoutStatus: 'not_required' });
        mocks.transferCreate.mockClear();
        expect((await deliver()).status).toBe(200);
        expect(mocks.transferCreate).not.toHaveBeenCalled();
      });

      it('takes back a payout that was being made during the refund', async () => {
        await database.update('orders', orderId, { payoutStatus: 'pending', stripeTransferId: undefined });
        transfers = transfers.filter((item) => item.destination !== 'acct_seller');
        const pay = mocks.transferCreate.getMockImplementation()!;
        mocks.transferCreate.mockImplementation(async (params: any) => {
          await refund();
          return pay(params);
        });
        expect((await deliver()).status).toBe(200);
        expect(mocks.reversalCreate).toHaveBeenCalledExactlyOnceWith('tr_acct_seller');
        expect(await order()).toMatchObject({ paymentStatus: 'refunded', payoutStatus: 'reversed' });
      });

      it('does not restock shipped items', async () => {
        await database.update('orders', orderId, { status: 'shipped' });
        expect((await refund()).jsonBody.order).toMatchObject({ paymentStatus: 'refunded', status: 'shipped' });
        expect(await stock()).toBe(4);
      });

      it('does not let a refunded order be shipped', async () => {
        await refund();
        expect((await invoke('updateSellerOrder', { status: 'shipped' }, {}, { id: orderId })).status).toBe(409);
      });

      it('makes a refund again, with a new key, after it was canceled in Stripe', async () => {
        await refund();
        await database.update('orders', orderId, { paymentStatus: 'refunding' });
        refunds[0].status = 'canceled';
        expect((await refund()).jsonBody.order).toMatchObject({ paymentStatus: 'refunded', stripeRefundId: 're_2', payoutStatus: 'reversed' });
        expect(mocks.refundCreate.mock.calls[1][1]).toEqual({ idempotencyKey: `order-${orderId}-refund-1` });
        expect(await stock()).toBe(5);
      });

      it('flags a refund the bank rejects until an admin has repaid the buyer', async () => {
        const settle = () => invoke('settleRejectedRefund', {}, {}, { id: orderId });
        const failed = () => {
          mocks.constructEvent.mockReturnValue({ id: 'evt_failed', type: 'refund.failed', data: { object: refunds[0] } });
          return invoke('stripeWebhook', {}, { 'stripe-signature': 'signed' });
        };
        await refund();
        refunds[0].status = 'failed';
        expect((await failed()).jsonBody.handled).toBe(true);
        expect((await order()).paymentStatus).toBe('refund_failed');
        const again = await refund();
        expect(again.status).toBe(409);
        expect(again.jsonBody.error.message).toContain('another way');
        expect(mocks.refundCreate).toHaveBeenCalledTimes(1);
        asSeller();
        expect((await settle()).status).toBe(403);
        asAdmin();
        expect((await settle()).jsonBody.order.paymentStatus).toBe('refunded');
        expect((await settle()).status).toBe(409);
        // Stripe can repeat the event.
        expect((await failed()).jsonBody.handled).toBe(false);
        expect((await order()).paymentStatus).toBe('refunded');
      });

      it('notices a rejected refund even if its event never arrived', async () => {
        await refund();
        await database.update('orders', orderId, { paymentStatus: 'refunding' });
        refunds[0].status = 'failed';
        expect((await refund()).status).toBe(409);
        expect((await order()).paymentStatus).toBe('refund_failed');
      });
    });
  });

  it('charges shipping per seller, free only when the items from that seller are over $50', () => {
    const line = (id: string, unitPrice: number, quantity = 1) => ({ sellerId: id, unitPrice, quantity });
    const lines = [line('at', 25, 2), line('over', 30), line('over', 20.01), line('small', 9.99)];
    expect([...shippingBySeller(lines, SHIPPING_RULE)]).toEqual([['at', 600], ['over', 0], ['small', 600]]);
    expect([...splitSellerPayouts(lines, SHIPPING_RULE, 0.1)]).toEqual([['at', 5100], ['over', 4501], ['small', 1499]]);
  });

  it('takes each seller\'s own fee when their lines have one, and the default otherwise', () => {
    const line = (id: string, unitPrice: number, feeRate?: number | null) => ({ sellerId: id, unitPrice, quantity: 1, feeRate });
    const lines = [line('cheap', 40, 0.05), line('none', 40, 0), line('older', 40, null), line('missing', 40)];
    // $40 of products and $6 shipping each: 5% keeps $2, 0% keeps nothing, the default 10% keeps $4.
    expect([...splitSellerPayouts(lines, SHIPPING_RULE, 0.1)]).toEqual([['cheap', 4400], ['none', 4600], ['older', 4200], ['missing', 4200]]);
  });

  it('rejects an address Stripe Tax cannot resolve without saving a checkout', async () => {
    await database.create('carts', { id: cartId, userId });
    await database.create('products', { id: productId, sellerId, name: 'Bowl', description: 'Clay', price: 20, inventory: 5, isActive: true });
    await database.create('cartItems', { id: 'item-1', cartId, productId, quantity: 1 });
    mocks.customerCreate.mockRejectedValue(Object.assign(new Error('bad address'), { statusCode: 400, code: 'customer_tax_location_invalid' }));
    const response = await invoke('createCheckoutSession', {
      cartId, shippingAddress: { name: 'Buyer', line1: '1 Main', city: 'Town', region: 'CA', postalCode: '00000', country: 'US' },
    });
    expect(response.status).toBe(400);
    expect(response.jsonBody.error.message).toContain('delivery address');
    expect(mocks.checkoutCreate).not.toHaveBeenCalled();
    expect(await database.count('checkoutSessions')).toBe(0);
  });

  it('verifies thin events and retrieves current account status', async () => {
    mocks.parseNotification.mockReturnValue({ id: 'evt_thin' });
    mocks.eventRetrieve.mockResolvedValue({ type: 'v2.core.account[requirements].updated', related_object: { id: 'acct_seller' } });
    const response = await invoke('stripeConnectWebhook', { id: 'evt_thin' }, { 'stripe-signature': 'signed' });
    expect(response.jsonBody).toMatchObject({ handled: true });
    expect(mocks.parseNotification).toHaveBeenCalledWith(expect.any(String), 'signed', 'thin-secret');
    expect(mocks.accountRetrieve).toHaveBeenCalledWith('acct_seller', { include: ['configuration.recipient', 'requirements'] });
    mocks.eventRetrieve.mockResolvedValue({ type: 'v2.core.account[configuration.recipient].capability_status_updated', related_object: { id: 'acct_seller' } });
    expect((await invoke('stripeConnectWebhook', {}, { 'stripe-signature': 'signed' })).jsonBody.handled).toBe(true);
    mocks.parseNotification.mockImplementation(() => { throw new Error('bad signature'); });
    expect((await invoke('stripeConnectWebhook', {}, { 'stripe-signature': 'bad' })).status).toBe(400);
  });

  it('fulfills destination charges started before multi-seller carts without a second transfer', async () => {
    await database.create('products', { id: productId, sellerId, name: 'Bowl', description: 'Clay', price: 20, inventory: 5, isActive: true });
    await database.create('checkoutSessions', { id: 'old-checkout', userId, cartId, stripeSessionId: 'cs_test', status: 'pending', shippingAddress: {} });
    await database.create('checkoutSessionItems', { id: 'old-item', checkoutSessionId: 'old-checkout', sellerId, productId, productName: 'Bowl', unitPrice: 20, quantity: 1 });
    const session = { id: 'cs_test', payment_status: 'unpaid', payment_intent: 'pi_test', metadata: { charge_pattern: 'destination' } };
    mocks.constructEvent.mockReturnValue({ id: 'evt_pending', type: 'checkout.session.completed', data: { object: session } });
    expect((await invoke('stripeWebhook', {}, { 'stripe-signature': 'signed' })).jsonBody.fulfilled).toBe(false);
    expect(await database.count('orders')).toBe(0);
    mocks.constructEvent.mockReturnValue({ id: 'evt_paid', type: 'checkout.session.async_payment_succeeded', data: { object: { ...session, payment_status: 'paid' } } });
    expect((await invoke('stripeWebhook', {}, { 'stripe-signature': 'signed' })).jsonBody.fulfilled).toBe(true);
    expect(await database.count('orders')).toBe(1);
    expect(mocks.transferCreate).not.toHaveBeenCalled();
    expect((await invoke('stripeWebhook', {}, { 'stripe-signature': 'signed' })).jsonBody.duplicate).toBe(true);
  });

  describe('product variants', () => {
    const options = [{ name: 'Size', values: ['S', 'M'] }, { name: 'Colour', values: ['Red', 'Blue'] }];
    const grid = [
      { values: ['S', 'Red'], price: 40, inventory: 3 }, { values: ['S', 'Blue'], price: 40, inventory: 0 },
      { values: ['M', 'Red'], price: 45, inventory: 2 }, { values: ['M', 'Blue'], price: 45, inventory: 1 },
    ];
    const suit = { name: 'Suit', slug: 'suit', category: 'Clothing', description: 'Wool', price: 1, inventory: 1, options, variants: grid };
    const body = { cartId, shippingAddress: { name: 'Buyer', line1: '1 Main', city: 'Town', region: 'CA', postalCode: '90001', country: 'US' } };
    const variantOf = (product: any, ...values: string[]) => product.variants.find((variant: any) => variant.values.join() === values.join());
    let suitProduct: any;

    beforeEach(async () => {
      mocks.productCreate.mockResolvedValue({ id: 'prod_suit' });
      suitProduct = (await invoke('createSellerProduct', suit)).jsonBody.product;
      await database.create('carts', { id: cartId, userId });
      mocks.paymentIntentRetrieve.mockResolvedValue({ latest_charge: { id: 'ch_test', balance_transaction: { currency: 'usd', exchange_rate: null } } });
      mocks.transferList.mockResolvedValue({ data: [] });
      mocks.transferCreate.mockResolvedValue({ id: 'tr_1' });
    });

    it.each([
      ['a missing combination', grid.slice(1)],
      ['a repeated combination', [...grid.slice(1), grid[1]]],
      ['an unknown value', [...grid.slice(1), { values: ['XL', 'Red'], price: 1, inventory: 1 }]],
    ])('refuses %s', (_, variants) => {
      expect(sellerProductSchema.safeParse({ ...suit, variants }).success).toBe(false);
    });

    it('refuses repeated names or values, and variants without names', () => {
      expect(sellerProductSchema.safeParse({ ...suit, options: [options[0], { name: 'size', values: ['Red', 'Blue'] }] }).success).toBe(false);
      expect(sellerProductSchema.safeParse({ ...suit, options: [{ name: 'Size', values: ['S', 's'] }], variants: [] }).success).toBe(false);
      expect(sellerProductSchema.safeParse({ ...suit, options: [], variants: grid }).success).toBe(false);
      expect(sellerProductSchema.safeParse({ ...suit, options: [], variants: [] }).success).toBe(true);
    });

    it('saves a price and stock for each combination, and sums them up for the product', async () => {
      expect(suitProduct).toMatchObject({ price: 40, inventory: 6, optionNames: ['Size', 'Colour'], options });
      expect(suitProduct.variants.map((variant: any) => [variant.values.join('/'), variant.price, variant.inventory]))
        .toEqual([['S/Red', 40, 3], ['S/Blue', 40, 0], ['M/Red', 45, 2], ['M/Blue', 45, 1]]);
      const shown = (await invoke('getProduct', {}, {}, { slug: 'suit' })).jsonBody.product;
      expect(shown).toMatchObject({ options, variants: suitProduct.variants });
    });

    it('asks for a variant, and keeps each one on its own cart line', async () => {
      expect((await invoke('addCartItem', { productId: suitProduct.id, quantity: 1 })).status).toBe(422);
      const smallRed = variantOf(suitProduct, 'S', 'Red');
      const mediumRed = variantOf(suitProduct, 'M', 'Red');
      await invoke('addCartItem', { productId: suitProduct.id, variantId: smallRed.id, quantity: 1 });
      await invoke('addCartItem', { productId: suitProduct.id, variantId: smallRed.id, quantity: 1 });
      const { cart } = (await invoke('addCartItem', { productId: suitProduct.id, variantId: mediumRed.id, quantity: 1 })).jsonBody;
      expect(cart.items.map((item: any) => [item.variantLabel, item.quantity, item.product.price, item.lineTotal]))
        .toEqual([['Size: S, Colour: Red', 2, 40, 80], ['Size: M, Colour: Red', 1, 45, 45]]);
      expect(cart.total).toBe(125);
      // Every cart answer names the maker, not only the one from GET /cart.
      expect(cart.items[0].product.sellerName).toEqual(expect.any(String));
      expect(cart.items[0].product.sellerName).not.toBe(suitProduct.sellerId);
    });

    it('checks the stock of the chosen variant and changes only that line', async () => {
      const mediumBlue = variantOf(suitProduct, 'M', 'Blue');
      const smallRed = variantOf(suitProduct, 'S', 'Red');
      await invoke('addCartItem', { productId: suitProduct.id, variantId: mediumBlue.id, quantity: 1 });
      await invoke('addCartItem', { productId: suitProduct.id, variantId: smallRed.id, quantity: 1 });
      const line = (variantId: string) => ({ method: 'PUT', url: 'http://localhost/api/test', params: { productId: suitProduct.id }, query: new URLSearchParams({ variantId }), headers: new Headers(), json: async () => ({ quantity: 2 }) });
      const tooMany = await mocks.handlers.get('updateCartItem')!(line(mediumBlue.id), { invocationId: 'test' });
      expect(tooMany.jsonBody.error.message).toBe('Only 1 units are available.');
      const changed = await mocks.handlers.get('updateCartItem')!(line(smallRed.id), { invocationId: 'test' });
      expect(changed.jsonBody.cart.items.map((item: any) => item.quantity)).toEqual([1, 2]);
      const removed = await mocks.handlers.get('removeCartItem')!({ ...line(mediumBlue.id), method: 'DELETE' }, { invocationId: 'test' });
      expect(removed.jsonBody.cart.items.map((item: any) => item.variantLabel)).toEqual(['Size: S, Colour: Red']);
    });

    it('charges the variant price, names it, takes its stock, and clears only the bought line', async () => {
      const mediumRed = variantOf(suitProduct, 'M', 'Red');
      await invoke('addCartItem', { productId: suitProduct.id, variantId: mediumRed.id, quantity: 2 });
      expect((await invoke('createCheckoutSession', body)).status).toBe(201);
      const [line] = mocks.checkoutCreate.mock.calls[0][0].line_items;
      expect([line.price_data.product_data.name, line.price_data.unit_amount, line.quantity]).toEqual(['Suit (Size: M, Colour: Red)', 4500, 2]);
      // Added after checkout began, so it stays in the cart.
      await invoke('addCartItem', { productId: suitProduct.id, variantId: variantOf(suitProduct, 'S', 'Red').id, quantity: 1 });
      const { metadata } = mocks.checkoutCreate.mock.calls[0][0];
      mocks.constructEvent.mockReturnValue({ id: 'evt_v', type: 'checkout.session.completed', data: { object: { id: 'cs_test', payment_status: 'paid', payment_intent: 'pi_test', metadata } } });
      expect((await invoke('stripeWebhook', {}, { 'stripe-signature': 'signed' })).jsonBody).toMatchObject({ fulfilled: true });
      expect(await database.findAll('orderItems')).toEqual([expect.objectContaining({ variantId: mediumRed.id, variantLabel: 'Size: M, Colour: Red', unitPrice: 45, quantity: 2 })]);
      expect(await database.findById('productVariants', mediumRed.id)).toMatchObject({ inventory: 0 });
      expect(await database.findById('products', suitProduct.id)).toMatchObject({ inventory: 4 });
      const left = (await invoke('getCart')).jsonBody.cart.items;
      expect(left.map((item: any) => item.variantLabel)).toEqual(['Size: S, Colour: Red']);
      const order = (await invoke('listSellerOrders')).jsonBody.items[0];
      expect(order.items[0]).toMatchObject({ productName: 'Suit', variantLabel: 'Size: M, Colour: Red' });
    });

    it('refuses to check out more than a variant has', async () => {
      const mediumBlue = variantOf(suitProduct, 'M', 'Blue');
      await database.create('cartItems', { id: 'too-many', cartId, productId: suitProduct.id, variantId: mediumBlue.id, quantity: 3 });
      const response = await invoke('createCheckoutSession', body);
      expect(response.status).toBe(402);
      expect(response.jsonBody.error.message).toBe('Suit (Size: M, Colour: Blue) has only 1 units available');
    });

    it('keeps variants that orders refer to, and empties cart lines for removed ones', async () => {
      const smallBlue = variantOf(suitProduct, 'S', 'Blue');
      const mediumRed = variantOf(suitProduct, 'M', 'Red');
      await invoke('addCartItem', { productId: suitProduct.id, variantId: mediumRed.id, quantity: 1 });
      await database.create('cartItems', { id: 'small-blue', cartId, productId: suitProduct.id, variantId: smallBlue.id, quantity: 1 });
      const smallOnly = { ...suit, options: [{ name: 'Size', values: ['S', 'M'] }], variants: [{ values: ['S'], price: 30, inventory: 4 }, { values: ['M'], price: 32, inventory: 0 }] };
      const updated = (await invoke('updateSellerProduct', smallOnly, {}, { id: suitProduct.id })).jsonBody.product;
      expect(updated).toMatchObject({ price: 30, inventory: 4, optionNames: ['Size'] });
      expect(updated.variants).toHaveLength(2);
      expect(await database.findById('productVariants', smallBlue.id)).toMatchObject({ isActive: false });
      expect((await invoke('getCart')).jsonBody.cart.items).toEqual([]);
      const plain = (await invoke('updateSellerProduct', { ...suit, options: [], variants: [], price: 25, inventory: 9 }, {}, { id: suitProduct.id })).jsonBody.product;
      expect(plain).toMatchObject({ price: 25, inventory: 9, options: [], variants: [] });
      expect((await invoke('addCartItem', { productId: suitProduct.id, quantity: 1 })).status).toBe(200);
    });

    it('puts refunded items back into their variant', async () => {
      const { changeStock } = await import('../src/services/variants.js');
      const smallBlue = variantOf(suitProduct, 'S', 'Blue');
      await changeStock(database, suitProduct.id, smallBlue.id, 2);
      expect(await database.findById('productVariants', smallBlue.id)).toMatchObject({ inventory: 2 });
      expect(await database.findById('products', suitProduct.id)).toMatchObject({ inventory: 8 });
    });
  });
});
