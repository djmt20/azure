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
}));

vi.mock('@azure/functions', () => ({ app: { http: (name: string, options: any) => mocks.handlers.set(name, options.handler) } }));
vi.mock('../src/services/registry.js', () => ({ getServices: () => mocks.services.current }));
vi.mock('../src/services/payments.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/services/payments.js')>(),
  getStripeClient: () => ({
    v2: { core: { accounts: { create: mocks.accountCreate, retrieve: mocks.accountRetrieve }, accountLinks: { create: mocks.linkCreate }, events: { retrieve: mocks.eventRetrieve } } },
    products: { create: mocks.productCreate },
    customers: { create: mocks.customerCreate },
    checkout: { sessions: { create: mocks.checkoutCreate } },
    webhooks: { constructEvent: mocks.constructEvent },
    parseEventNotification: mocks.parseNotification,
    transfers: { create: mocks.transferCreate, list: mocks.transferList },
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

function request(body: unknown = {}, headers: Record<string, string> = {}) {
  return {
    method: 'POST', url: 'http://localhost/api/test', query: new URLSearchParams(), params: {},
    headers: new Headers(headers), json: async () => body, text: async () => JSON.stringify(body),
  };
}

async function invoke(name: string, body: unknown = {}, headers: Record<string, string> = {}) {
  return mocks.handlers.get(name)!(request(body, headers), { invocationId: 'test' });
}

describe('Stripe Connect integration', () => {
  let database: InMemoryDatabaseService;

  beforeEach(async () => {
    vi.clearAllMocks();
    database = new InMemoryDatabaseService();
    mocks.services.current = { database, auth: { authenticate: () => ({ id: userId, email: 'seller@example.test', role: 'seller' }) } };
    await database.create('sellers', { id: sellerId, userId, displayName: 'Maker', stripeAccountId: 'acct_seller' });
    mocks.accountRetrieve.mockResolvedValue(readyAccount);
    mocks.customerCreate.mockResolvedValue({ id: 'cus_test' });
    mocks.checkoutCreate.mockResolvedValue({ id: 'cs_test', url: 'https://checkout.stripe.test/session' });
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
    expect(await database.findById('sellers', sellerId)).toMatchObject({ stripeAccountId: 'acct_new' });
    expect(mocks.linkCreate).toHaveBeenCalledWith(expect.objectContaining({ account: 'acct_new' }));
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

  describe('multi-seller checkout', () => {
    const otherSellerId = '00000000-0000-4000-8000-000000000005';
    const otherProductId = '00000000-0000-4000-8000-000000000006';
    const body = { cartId, shippingAddress: { name: 'Buyer', line1: '1 Main', city: 'Town', region: 'CA', postalCode: '90001', country: 'US' } };
    const settled = { id: 'ch_test', balance_transaction: { currency: 'cad', exchange_rate: 1.44085 } };

    beforeEach(async () => {
      await database.create('carts', { id: cartId, userId });
      await database.create('products', { id: productId, sellerId, name: 'Bowl', description: 'Clay', price: 20, inventory: 5, isActive: true });
      await database.create('cartItems', { id: 'item-1', cartId, productId, quantity: 1 });
      await database.create('sellers', { id: otherSellerId, userId: 'other', displayName: 'Other', stripeAccountId: 'acct_other' });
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

    it('names the seller who cannot be paid and charges nobody', async () => {
      mocks.accountRetrieve.mockImplementation(async (id: string) => (id === 'acct_other' ? { configuration: {} } : readyAccount));
      const response = await invoke('createCheckoutSession', body);
      expect(response.status).toBe(402);
      expect(response.jsonBody.error.message).toContain('Other is not yet ready');
      expect(mocks.customerCreate).not.toHaveBeenCalled();
      expect(mocks.checkoutCreate).not.toHaveBeenCalled();
      expect(await database.count('checkoutSessions')).toBe(0);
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
  });

  it('charges shipping per seller, free only when the items from that seller are over $50', () => {
    const line = (id: string, unitPrice: number, quantity = 1) => ({ sellerId: id, unitPrice, quantity });
    const lines = [line('at', 25, 2), line('over', 30), line('over', 20.01), line('small', 9.99)];
    expect([...shippingBySeller(lines, SHIPPING_RULE)]).toEqual([['at', 600], ['over', 0], ['small', 600]]);
    expect([...splitSellerPayouts(lines, SHIPPING_RULE, 0.1)]).toEqual([['at', 5100], ['over', 4501], ['small', 1499]]);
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
});