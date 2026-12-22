import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryDatabaseService } from '../src/services/database.js';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (request: unknown, context: unknown) => Promise<any>>(),
  services: { current: {} as any },
}));
vi.mock('@azure/functions', () => ({ app: { http: (name: string, options: any) => mocks.handlers.set(name, options.handler) } }));
vi.mock('@azure/identity', () => ({ DefaultAzureCredential: class { getToken = async () => ({ token: 'identity-token' }); } }));
vi.mock('../src/services/registry.js', () => ({ getServices: () => mocks.services.current }));
vi.mock('../src/services/payments.js', () => ({
  getStripeClient: () => ({ products: { create: async () => ({ id: 'prod' }), update: async () => ({}) } }),
  stripeOperation: (operation: () => unknown) => operation(),
}));
await import('../src/functions/sellerProducts.js');
const { translateMissingDescriptions, translateToFrench } = await import('../src/services/translation.js');

const translator = vi.fn();
const answer = (content: string, finish_reason = 'stop') => Response.json({ choices: [{ finish_reason, message: { content } }] });
const sellerId = '00000000-0000-4000-8000-000000000001';
const input = { name: 'Bowl', slug: 'bowl', category: 'Home', description: 'Clay bowl', price: 12, inventory: 3 };
let database: InMemoryDatabaseService;

const send = (name: string, body: unknown, params = {}) => mocks.handlers.get(name)!({
  method: 'POST', url: 'http://localhost/api/test', query: new URLSearchParams(), params, headers: new Headers(), json: async () => body,
}, { invocationId: 'test' });
const addProduct = (values: Record<string, unknown>) => database.create<any>('products', { ...input, sellerId, isActive: true, ...values });

beforeEach(async () => {
  database = new InMemoryDatabaseService();
  await database.create('sellers', { id: sellerId, userId: 'user', displayName: 'Maker', stripeAccountId: 'acct', currency: 'usd' });
  mocks.services.current = { database, auth: { authenticate: () => ({ id: 'user', email: 'a@example.test', role: 'seller' }) } };
  vi.stubEnv('TRANSLATION_ENDPOINT', 'https://ai.example/');
  vi.stubEnv('TRANSLATION_DEPLOYMENT', 'product-translation');
  vi.stubGlobal('fetch', translator);
  translator.mockReset().mockImplementation(async (_url, { body }) => answer(`[fr] ${JSON.parse(body).messages[1].content}`));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('French descriptions', () => {
  it('asks for Canadian French with the identity of the API', async () => {
    expect(await translateToFrench('Clay bowl')).toBe('[fr] Clay bowl');
    const [url, options] = translator.mock.calls[0]!;
    expect(url).toBe('https://ai.example/openai/v1/chat/completions');
    expect(JSON.parse(options.body)).toMatchObject({ model: 'product-translation', messages: [{ role: 'system', content: expect.stringContaining('Canadian French') }, { role: 'user', content: 'Clay bowl' }] });
    expect(options.headers.Authorization).toBe('Bearer identity-token');
  });

  it('translates a new product, and again only when its description changes', async () => {
    const { product } = (await send('createSellerProduct', input)).jsonBody;
    expect(product).toMatchObject({ description: 'Clay bowl', descriptionFr: '[fr] Clay bowl' });
    await send('updateSellerProduct', { ...input, price: 15 }, { id: product.id });
    expect(translator).toHaveBeenCalledTimes(1);
    const updated = await send('updateSellerProduct', { ...input, description: 'Oak bowl' }, { id: product.id });
    expect(updated.jsonBody.product.descriptionFr).toBe('[fr] Oak bowl');
  });

  it('translates the short description, and again only when it changes', async () => {
    const { product } = (await send('createSellerProduct', { ...input, shortDescription: 'Holds soup' })).jsonBody;
    expect(product).toMatchObject({ shortDescription: 'Holds soup', shortDescriptionFr: '[fr] Holds soup', descriptionFr: '[fr] Clay bowl' });
    await send('updateSellerProduct', { ...input, shortDescription: 'Holds soup', price: 15 }, { id: product.id });
    expect(translator).toHaveBeenCalledTimes(2);
    const updated = (await send('updateSellerProduct', { ...input, shortDescription: 'Holds salad' }, { id: product.id })).jsonBody.product;
    expect(updated).toMatchObject({ shortDescriptionFr: '[fr] Holds salad', descriptionFr: '[fr] Clay bowl' });
    expect(translator).toHaveBeenCalledTimes(3);
    const cleared = (await send('updateSellerProduct', input, { id: product.id })).jsonBody.product;
    expect(cleared).toMatchObject({ shortDescription: '', shortDescriptionFr: null });
  });

  it('refuses a short description over 300 characters', async () => {
    expect((await send('createSellerProduct', { ...input, shortDescription: 'x'.repeat(301) })).status).toBe(422);
  });

  it('saves the product without French, never with outdated French, when translation fails', async () => {
    const { product } = (await send('createSellerProduct', input)).jsonBody;
    translator.mockResolvedValue(new Response('', { status: 429 }));
    const updated = await send('updateSellerProduct', { ...input, description: 'Oak bowl' }, { id: product.id });
    expect(updated.status).toBe(200);
    expect(updated.jsonBody.product).toMatchObject({ description: 'Oak bowl', descriptionFr: null });
  });

  it('keeps the exact words of a seller who writes in French', async () => {
    translator.mockResolvedValue(answer('UNCHANGED'));
    const { product } = (await send('createSellerProduct', { ...input, description: 'Bol en grès émaillé' })).jsonBody;
    expect(product.descriptionFr).toBe('Bol en grès émaillé');
  });

  it('does not keep a translation that was cut short', async () => {
    translator.mockResolvedValue(answer('Bol en', 'length'));
    expect((await send('createSellerProduct', input)).jsonBody.product.descriptionFr).toBeNull();
  });

  it('does not translate an empty description', async () => {
    expect((await send('createSellerProduct', { ...input, description: '' })).jsonBody.product.descriptionFr).toBeNull();
    expect(translator).not.toHaveBeenCalled();
  });

  it('fills in products that have no French', async () => {
    const old = await addProduct({ slug: 'old' });
    await addProduct({ slug: 'done', descriptionFr: 'Déjà traduit' });
    await addProduct({ slug: 'blank', description: '' });
    await addProduct({ slug: 'removed', isActive: false });
    expect(await translateMissingDescriptions(database)).toBe(1);
    expect(await database.findById('products', old.id)).toMatchObject({ descriptionFr: '[fr] Clay bowl' });
  });

  it('fills in short descriptions that have no French', async () => {
    const both = await addProduct({ slug: 'both', shortDescription: 'Holds soup' });
    const shortOnly = await addProduct({ slug: 'short', description: '', shortDescription: 'Holds tea', descriptionFr: null });
    await addProduct({ slug: 'done', descriptionFr: 'Déjà', shortDescription: 'Holds rice', shortDescriptionFr: 'Déjà' });
    expect(await translateMissingDescriptions(database)).toBe(3);
    expect(await database.findById('products', both.id)).toMatchObject({ descriptionFr: '[fr] Clay bowl', shortDescriptionFr: '[fr] Holds soup' });
    expect(await database.findById('products', shortOnly.id)).toMatchObject({ shortDescriptionFr: '[fr] Holds tea' });
  });

  it('leaves out a description that changed while it was being translated', async () => {
    const product = await addProduct({});
    translator.mockImplementation(async () => {
      await database.update<any>('products', product.id, { description: 'Oak bowl' });
      return answer('Bol en argile');
    });
    expect(await translateMissingDescriptions(database)).toBe(0);
    expect((await database.findById<any>('products', product.id)).descriptionFr).toBeUndefined();
  });

  it('gets past one bad description, but stops when the service is down', async () => {
    for (const slug of ['a', 'b', 'c', 'd', 'e']) await addProduct({ slug });
    translator.mockResolvedValueOnce(new Response('', { status: 400 }));
    expect(await translateMissingDescriptions(database)).toBe(4);
    for (const slug of ['f', 'g', 'h', 'i', 'j']) await addProduct({ slug });
    translator.mockReset().mockResolvedValue(new Response('', { status: 503 }));
    expect(await translateMissingDescriptions(database)).toBe(0);
    expect(translator).toHaveBeenCalledTimes(3);
  });

  it('does nothing when translation is not set up', async () => {
    vi.stubEnv('TRANSLATION_ENDPOINT', '');
    await addProduct({});
    expect(await translateMissingDescriptions(database)).toBe(0);
    expect((await send('createSellerProduct', { ...input, slug: 'new' })).status).toBe(201);
    expect(translator).not.toHaveBeenCalled();
  });
});
