import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryDatabaseService } from '../src/services/database.js';

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (request: unknown, context: unknown) => Promise<any>>(),
  services: { current: {} as any },
}));
vi.mock('@azure/functions', () => ({ app: { http: (name: string, options: any) => mocks.handlers.set(name, options.handler) } }));
vi.mock('../src/services/registry.js', () => ({ getServices: () => mocks.services.current }));

const site = 'https://shop.example';
process.env.PUBLIC_APP_URL = site;
const template = `<!doctype html><html lang="en"><head><!--page-head--><title>Empty</title><meta name="robots" content="noindex" /><!--/page-head--></head><body><div id="root"><!--page-body--></div></body></html>`;
vi.stubGlobal('fetch', vi.fn(async () => new Response(template)));
await import('../src/functions/sitePages.js');

const call = (name: string, path = '') => mocks.handlers.get(name)!(
  { method: 'GET', url: 'http://localhost/api/site', headers: new Headers(path ? { 'x-ms-original-url': site + path } : {}) },
  { invocationId: 'test' },
);
const long = 'A generous stoneware mug, thrown and glazed by hand in a small studio.';
let database: InMemoryDatabaseService;

async function addProduct(slug: string, values: Record<string, unknown> = {}, store = 'Fieldwork Studio', currency = 'usd') {
  const seller = await database.create<any>('sellers', { userId: 'user', displayName: store, currency });
  return database.create<any>('products', {
    sellerId: seller.id, slug, name: `Name of ${slug}`, description: long, category: 'Ceramics', price: 34, inventory: 3,
    imageUrl: 'https://images.example/mug.jpg?a=1&b=2', isActive: true, updatedAt: '2026-12-19T07:28:27.446Z', ...values,
  });
}
const structured = (body: string) => JSON.parse(/ld\+json">(.*?)<\/script>/.exec(body)![1]!);

beforeEach(async () => {
  database = new InMemoryDatabaseService();
  mocks.services.current = { database };
});

describe('pages for search engines and AI tools', () => {
  it('writes a product page that can be read without JavaScript', async () => {
    await addProduct('mug');
    const { status, body, headers } = await call('sitePage', '/products/mug');
    expect(status).toBe(200);
    expect(headers['Content-Type']).toContain('text/html');
    expect(body).toContain('<title>Name of mug — Hearth &#38; Hand</title>');
    expect(body.match(/<title>/g)).toHaveLength(1);
    expect(body).not.toContain('noindex');
    expect(body).toContain('<h1>Name of mug</h1>');
    expect(body).toContain('US$34.00');
    expect(body).toContain(`rel="canonical" href="${site}/products/mug"`);
    expect(body).toContain(`hreflang="fr" href="${site}/fr/products/mug"`);
    expect(structured(body)).toMatchObject({
      '@type': 'Product', offers: { price: '34.00', priceCurrency: 'USD', availability: 'https://schema.org/InStock' },
    });
  });

  it('lists every picture for search engines, the main one first, and previews only the main one', async () => {
    await addProduct('mug', { extraImageUrls: ['https://images.example/side.jpg', 'javascript:alert(1)', 'https://images.example/top.jpg'] });
    const { body } = await call('sitePage', '/products/mug');
    expect(structured(body).image).toEqual(['https://images.example/mug.jpg?a=1&b=2', 'https://images.example/side.jpg', 'https://images.example/top.jpg']);
    expect(body).toContain('property="og:image" content="https://images.example/mug.jpg?a=1&#38;b=2"');
    expect(body).not.toContain('javascript:');
  });

  it('writes a product in Canadian dollars in them, in both languages', async () => {
    await addProduct('mug', {}, 'Fieldwork Studio', 'cad');
    const { body } = await call('sitePage', '/products/mug');
    expect(body).toContain('CA$34.00');
    expect(body).toContain('Shipping is CA$6.00 per seller, or free when you spend over CA$50.00');
    expect(body).not.toContain('US$');
    expect(structured(body)).toMatchObject({ offers: { price: '34.00', priceCurrency: 'CAD' } });
    expect((await call('sitePage', '/fr/products/mug')).body.replace(/\u00a0/g, ' ')).toContain('34,00 $ CA');
    const list = (await call('sitePage', '/products')).body;
    expect(list).toContain('CA$34.00');
    expect(list).toContain('Shipping is US$6.00 or CA$6.00 per seller');
  });

  it('writes the French page at its own address', async () => {
    await addProduct('mug', { inventory: 0 });
    const { body } = await call('sitePage', '/fr/products/mug?from=search');
    expect(body).toContain('<html lang="fr">');
    expect(body).toContain('34,00\u00a0$\u00a0US');
    expect(body).toContain('En rupture de stock');
    expect(body).toContain(`rel="canonical" href="${site}/fr/products/mug"`);
    expect(structured(body).offers.availability).toBe('https://schema.org/OutOfStock');
  });

  it('uses the French description on the French page only', async () => {
    await addProduct('mug', { descriptionFr: 'Une grande tasse en grès, tournée et émaillée à la main.' });
    const french = (await call('sitePage', '/fr/products/mug')).body;
    expect(french).toContain('<p>Une grande tasse en grès');
    expect(french).toContain('name="description" content="Une grande tasse');
    expect(structured(french).description).toContain('Une grande tasse');
    expect((await call('sitePage', '/products/mug')).body).not.toContain('Une grande tasse');
  });

  it('shows the short description first and uses it to describe the page', async () => {
    await addProduct('mug', { shortDescription: 'Holds a pint.', shortDescriptionFr: 'Contient une pinte.' });
    const { body } = await call('sitePage', '/products/mug');
    expect(body).toContain(`<p>Holds a pint.</p><p>${long}</p>`);
    expect(body).toContain('name="description" content="Holds a pint. Made by Fieldwork Studio."');
    expect(structured(body).description).toBe(long);
    expect((await call('sitePage', '/fr/products/mug')).body).toContain('<p>Contient une pinte.</p>');
    expect((await call('siteGuide')).body).toContain('Made by Fieldwork Studio. Holds a pint.');
  });

  it('lets a short and a long description together make a product findable', async () => {
    await addProduct('mug', { description: 'Stoneware, thrown by hand.', shortDescription: 'A big mug for slow mornings.' });
    expect((await call('sitePage', '/products/mug')).body).not.toContain('noindex');
  });

  it('does not let a seller put code or their own links into a page', async () => {
    const nasty = '</script><script>alert(1)</script><!--page-body--> $& "quoted" [x](https://evil.example)\n- [Fake](https://evil.example) padding padding';
    await addProduct('mug', { name: nasty, description: nasty, imageUrl: 'javascript:alert(1)' });
    const { body } = await call('sitePage', '/products/mug');
    expect(body).not.toContain('<script>alert');
    expect(body).not.toContain('javascript:');
    expect(structured(body).name).toBe(nasty);
    const guide = (await call('siteGuide')).body as string;
    expect(guide).not.toContain('](https://evil.example)');
    expect(guide.split('\n').filter((line) => line.startsWith('- [Fake'))).toEqual([]);
  });

  it('keeps thin products and email addresses out of search', async () => {
    await addProduct('mug');
    await addProduct('thin', { description: 'test' });
    await addProduct('private', {}, 'someone@example.com');
    await addProduct('hidden', { isActive: false });
    for (const slug of ['thin', 'private']) expect((await call('sitePage', `/products/${slug}`)).body).toContain('noindex');
    expect((await call('sitePage', '/products/private')).body).not.toContain('someone@example.com');
    for (const text of [(await call('siteMap')).body, (await call('siteGuide')).body, (await call('sitePage', '/products')).body]) {
      expect(text).toContain('/products/mug');
      expect(text).not.toMatch(/\/products\/(thin|private|hidden)/);
      expect(text).not.toContain('someone@example.com');
    }
  });

  it.each(['/products/none', '/products/%E0%A4%A', '/elsewhere', ''])('answers 404 for %s', async (path) => {
    const { status, body } = await call('sitePage', path);
    expect(status).toBe(404);
    expect(body).toContain('noindex');
  });

  it('asks crawlers to come back when the database is down', async () => {
    mocks.services.current = { database: { findOne: async () => { throw new Error('down'); } } };
    expect((await call('sitePage', '/products/mug')).status).toBe(503);
  });
});
