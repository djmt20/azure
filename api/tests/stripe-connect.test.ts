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
    transfers: { create: mocks.transferCreate },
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

  it('creates a hosted destination charge and rejects mixed-seller carts', async () => {
    await database.create('carts', { id: cartId, userId });
    await database.create('products', { id: productId, sellerId, name: 'Bowl', description: 'Clay', price: 20, inventory: 5, isActive: true });
    await database.create('cartItems', { id: 'item-1', cartId, productId, quantity: 2 });
    const body = { cartId, shippingAddress: { name: 'Buyer', line1: '1 Main', city: 'Town', region: 'CA', postalCode: '90001', country: 'US' } };
    const response = await invoke('createCheckoutSession', body);
    expect(response.jsonBody.url).toBe('https://checkout.stripe.test/session');
    expect(mocks.checkoutCreate).toHaveBeenCalledWith(expect.objectContaining({
      // $40 products + $6 shipping - $4 fee. Tax stays with the platform.
      payment_intent_data: expect.objectContaining({ transfer_data: { destination: 'acct_seller', amount: 4200 } }),
      customer: 'cus_test',
      automatic_tax: { enabled: true, liability: { type: 'self' } },
      success_url: expect.stringContaining('{CHECKOUT_SESSION_ID}'),
    }));
    const session = mocks.checkoutCreate.mock.calls[0][0];
    expect(session.payment_intent_data).not.toHaveProperty('application_fee_amount');
    expect(session.line_items.map((line: any) => [line.price_data.product_data.name, line.price_data.unit_amount, line.price_data.tax_behavior]))
      .toEqual([['Bowl', 2000, 'exclusive'], ['Shipping', 600, 'exclusive']]);
    expect(mocks.customerCreate).toHaveBeenCalledWith(expect.objectContaining({
      shipping: { name: 'Buyer', address: expect.objectContaining({ line1: '1 Main', state: 'CA', postal_code: '90001', country: 'US' }) },
      tax: { validate_location: 'immediately' },
    }));
    const otherSellerId = '00000000-0000-4000-8000-000000000005';
    const otherProductId = '00000000-0000-4000-8000-000000000006';
    await database.create('sellers', { id: otherSellerId, userId: 'other', displayName: 'Other', stripeAccountId: 'acct_other' });
    await database.create('products', { id: otherProductId, sellerId: otherSellerId, name: 'Cup', description: '', price: 10, inventory: 5, isActive: true });
    await database.create('cartItems', { id: 'item-2', cartId, productId: otherProductId, quantity: 1 });
    const mixed = await invoke('createCheckoutSession', body);
    expect(mixed.status).toBe(402);
    expect(mixed.jsonBody.error.message).toContain('one seller');
    expect(mocks.checkoutCreate).toHaveBeenCalledTimes(1);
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

  it('fulfills paid destination charges without creating a second transfer', async () => {
    await database.create('carts', { id: cartId, userId });
    await database.create('products', { id: productId, sellerId, name: 'Bowl', description: 'Clay', price: 20, inventory: 5, isActive: true });
    await database.create('cartItems', { id: 'item-1', cartId, productId, quantity: 1 });
    const body = { cartId, shippingAddress: { name: 'Buyer', line1: '1 Main', city: 'Town', region: 'CA', postalCode: '90001', country: 'US' } };
    await invoke('createCheckoutSession', body);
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