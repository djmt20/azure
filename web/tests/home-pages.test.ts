import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyPage, homePage, robotsText } from '../homePages';
import { pathInLanguage } from '../src/i18n';

const template = readFileSync(join(__dirname, '../index.html'), 'utf8');
const site = 'https://shop.example';

describe('pages for search engines', () => {
  it('writes a readable home page in each language, pointing at the other', () => {
    const english = homePage(template, site, 'en');
    const french = homePage(template, site, 'fr');
    expect(english).toContain('<html lang="en">');
    expect(english).toContain('<h1>Meet makers worth discovering</h1>');
    expect(english).toContain('<link rel="canonical" href="https://shop.example/" />');
    expect(french).toContain('<html lang="fr">');
    expect(french).toContain('<h1>Des artisans à découvrir</h1>');
    expect(french).toContain('<link rel="canonical" href="https://shop.example/fr" />');
    for (const page of [english, french]) {
      expect(page).toContain('hreflang="en" href="https://shop.example/"');
      expect(page).toContain('hreflang="fr" href="https://shop.example/fr"');
      expect(page.match(/<title>/g)).toHaveLength(1);
      expect(page).not.toContain('noindex');
      expect(() => JSON.parse(/ld\+json">(.*?)<\/script>/.exec(page)![1]!)).not.toThrow();
    }
  });

  it('keeps every other page out of search results', () => {
    const page = emptyPage(template);
    expect(page).toContain('content="noindex"');
    expect(page).not.toContain('canonical');
    expect(page).toContain('<!--page-body-->');
  });

  it('welcomes crawlers and names the sitemap', () => {
    expect(robotsText(site)).toContain('Allow: /\n');
    expect(robotsText(site)).toContain('Sitemap: https://shop.example/sitemap.xml');
  });

  it('sends the hosting to the API for product pages, and to the empty page otherwise', () => {
    const config = JSON.parse(readFileSync(join(__dirname, '../public/staticwebapp.config.json'), 'utf8'));
    const rewrites = Object.fromEntries(config.routes.map((item: { route: string; rewrite: string }) => [item.route, item.rewrite]));
    for (const route of ['/products', '/products/*', '/fr/products', '/fr/products/*']) expect(rewrites[route]).toBe('/api/site/page');
    expect(config.navigationFallback.rewrite).toBe('/app.html');
  });

  it.each([
    ['/', 'fr', '/fr'], ['/products/mug', 'fr', '/fr/products/mug'], ['/fr', 'en', '/'],
    ['/fr/products/mug', 'en', '/products/mug'], ['/cart', 'fr', undefined], ['/cart', 'en', undefined],
  ] as const)('moves from %s to %s', (path, language, expected) => {
    expect(pathInLanguage(path, language)).toBe(expected);
  });
});
