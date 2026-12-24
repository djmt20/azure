import { CURRENCIES, formatMoney, type Currency } from '../../../shared/currency.js';
import type { Language, Product, ProductVariant, Seller } from '../../../shared/types/entities.js';
import { optionsFromVariants } from '../../../shared/variants.js';
import { escapeHtml, fillPage, renderHead, shorten } from '../../../shared/seo.js';
import type { IDatabaseService } from './database.js';
import { SHIPPING_RULE } from './payouts.js';

/** Search engines skip pages that say very little, and a few of them can hold back the whole site. */
const MIN_DESCRIPTION = 50;

export interface ListedProduct {
  product: Product;
  /** Left out when the seller used an email address as their store name. */
  seller?: string;
  /** The seller's, which the product is priced in. */
  currency: Currency;
  /** Whether search engines and AI tools should be told about it. */
  findable: boolean;
}

const words = {
  en: {
    money: (amount: number, currency: Currency) => formatMoney(amount, currency, 'en'),
    or: 'or',
    home: 'Hearth & Hand home',
    all: 'All products',
    allText: 'Handmade and small-batch goods from independent makers, with prices in US dollars.',
    madeBy: (seller: string) => `Made by ${seller}`,
    category: 'Category:',
    price: 'Price:',
    from: (price: string) => `from ${price}`,
    inStock: 'Ready to ship',
    outOfStock: 'Out of stock',
    shipping: (cost: string, over: string) => `Shipping is ${cost} per seller, or free when you spend over ${over} with that seller.`,
    more: 'More from independent makers',
    gone: 'This product is no longer available.',
    unavailable: 'This page could not be loaded just now.',
  },
  fr: {
    money: (amount: number, currency: Currency) => formatMoney(amount, currency, 'fr'),
    or: 'ou',
    home: 'Accueil de Hearth & Hand',
    all: 'Tous les produits',
    allText: 'Des objets faits main et en petite série par des artisans indépendants. Prix en dollars américains.',
    madeBy: (seller: string) => `Fabriqué par ${seller}`,
    category: 'Catégorie\u00a0:',
    price: 'Prix\u00a0:',
    from: (price: string) => `à partir de ${price}`,
    inStock: 'Prêt à expédier',
    outOfStock: 'En rupture de stock',
    shipping: (cost: string, over: string) => `Livraison à ${cost} par vendeur, ou gratuite pour plus de ${over} d’achats chez ce vendeur.`,
    more: 'D’autres créations d’artisans indépendants',
    gone: 'Ce produit n’est plus offert.',
    unavailable: 'Cette page n’a pas pu être chargée pour le moment.',
  },
};

const prefix = (language: Language) => (language === 'fr' ? '/fr' : '');
const productPath = (product: Product) => `/products/${encodeURIComponent(product.slug)}`;
const addresses = (site: string, path: string) => ({ en: site + path, fr: `${site}/fr${path}` });
/** Shipping costs the same number in each currency: in one product's currency, or in each for the whole shop. */
const shippingLine = (language: Language, currency?: Currency) => {
  const { money, shipping, or } = words[language];
  const amounts = (cents: number) => (currency ? [currency] : CURRENCIES).map((code) => money(cents / 100, code)).join(` ${or} `);
  return shipping(amounts(SHIPPING_RULE.perSellerCents), amounts(SHIPPING_RULE.freeOverCents));
};

export function describeListing(product: Product, seller: Seller | null | undefined): ListedProduct {
  const name = seller?.displayName;
  const named = name !== undefined && !name.includes('@');
  return {
    product,
    seller: named ? name : undefined,
    currency: seller?.currency ?? 'usd',
    findable: named && !product.name.includes('@') && `${product.shortDescription ?? ''} ${product.description ?? ''}`.trim().length >= MIN_DESCRIPTION,
  };
}

/** Everything on sale that is ready to be found, newest first. */
export async function findableProducts(database: IDatabaseService): Promise<ListedProduct[]> {
  const [products, sellers] = await Promise.all([
    database.findAll<Product>('products', { filter: { isActive: true }, orderBy: 'createdAt', orderDirection: 'desc' }),
    database.findAll<Seller>('sellers'),
  ]);
  const byId = new Map(sellers.map((seller) => [seller.id, seller]));
  return products.map((product) => describeListing(product, byId.get(product.sellerId))).filter(({ findable }) => findable);
}

const productLinks = (language: Language, items: ListedProduct[]) => `<ul>${items.map(({ product, seller, currency }) =>
  `<li><a href="${escapeHtml(prefix(language) + productPath(product))}">${escapeHtml(product.name)}</a>${seller ? `, ${escapeHtml(seller)}` : ''}: ${words[language].money(product.price, currency)}</li>`).join('')}</ul>`;

const page = (language: Language, content: string) =>
  `<main class="page-shell"><p><a href="${prefix(language) || '/'}">${escapeHtml(words[language].home)}</a></p>${content}</main>`;

export function productPage(template: string, site: string, language: Language, listing: ListedProduct, others: ListedProduct[], variants: ProductVariant[] = []): string {
  const { product, seller, findable, currency } = listing;
  const text = words[language];
  const description = (language === 'fr' && product.descriptionFr) || (product.description ?? '');
  const summary = (language === 'fr' && product.shortDescriptionFr) || (product.shortDescription ?? '');
  const images = [product.imageUrl, ...(product.extraImageUrls ?? [])].filter((url): url is string => /^https?:\/\//.test(url ?? ''));
  const [image] = images;
  const available = product.inventory > 0;
  const prices = variants.map(({ price }) => Number(price));
  const [low, high] = prices.length ? [Math.min(...prices), Math.max(...prices)] : [Number(product.price), Number(product.price)];
  const priceText = low === high ? text.money(low, currency) : text.from(text.money(low, currency));
  const choices = variants.length ? optionsFromVariants(product.optionNames ?? [], variants) : [];
  const availability = `https://schema.org/${available ? 'InStock' : 'OutOfStock'}`;
  const pages = addresses(site, productPath(product));
  const head = renderHead({
    language,
    title: `${product.name} — Hearth & Hand`,
    description: shorten([summary || description, seller && `${text.madeBy(seller)}.`].filter(Boolean).join(' ') || text.allText, 160),
    addresses: findable ? pages : undefined,
    image,
    type: 'product',
    structuredData: [{
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.name,
      description: description || summary,
      category: product.category,
      sku: product.slug,
      ...(image && { image: images }),
      ...(seller && { brand: { '@type': 'Brand', name: seller } }),
      offers: low === high ? {
        '@type': 'Offer',
        url: pages[language],
        price: low.toFixed(2),
        priceCurrency: currency.toUpperCase(),
        availability,
        ...(seller && { seller: { '@type': 'Organization', name: seller } }),
      } : {
        '@type': 'AggregateOffer',
        url: pages[language],
        lowPrice: low.toFixed(2),
        highPrice: high.toFixed(2),
        offerCount: variants.length,
        priceCurrency: currency.toUpperCase(),
        availability,
      },
    }],
  });
  const body = page(language, [
    `<h1>${escapeHtml(product.name)}</h1>`,
    ...(image ? [`<img src="${escapeHtml(image)}" alt="${escapeHtml(product.name)}" width="320" />`] : []),
    ...(seller ? [`<p>${escapeHtml(text.madeBy(seller))}</p>`] : []),
    ...[summary, description].filter(Boolean).map((words) => `<p>${escapeHtml(words)}</p>`),
    `<p>${text.price} ${priceText}. ${available ? text.inStock : text.outOfStock}. ${text.category} ${escapeHtml(product.category)}.</p>`,
    ...choices.map(({ name, values }) => `<p>${escapeHtml(name)}: ${values.map(escapeHtml).join(', ')}</p>`),
    `<p>${shippingLine(language, currency)}</p>`,
    ...(others.length ? [`<h2>${text.more}</h2>`, productLinks(language, others)] : []),
  ].join(''));
  return fillPage(template, language, head, body);
}

export function listPage(template: string, site: string, language: Language, items: ListedProduct[]): string {
  const text = words[language];
  return fillPage(
    template,
    language,
    renderHead({ language, title: `${text.all} — Hearth & Hand`, description: text.allText, addresses: addresses(site, '/products') }),
    page(language, `<h1>${text.all}</h1><p>${text.allText}</p><p>${shippingLine(language)}</p>${productLinks(language, items)}`),
  );
}

export function messagePage(template: string, language: Language, message: 'gone' | 'unavailable'): string {
  const text = words[language][message];
  return fillPage(template, language, renderHead({ language, title: `${text} — Hearth & Hand`, description: text }), page(language, `<p>${text}</p>`));
}

export function sitemap(site: string, items: ListedProduct[]): string {
  const paths = [{ path: '' }, { path: '/products' }, ...items.map(({ product }) => ({ path: productPath(product), changed: product.updatedAt }))];
  const entries = paths.flatMap(({ path, changed }: { path: string; changed?: string | Date }) => {
    const both = addresses(site, path);
    if (!path) both.en = `${site}/`;
    const alternates = [['en', both.en], ['fr', both.fr], ['x-default', both.en]]
      .map(([language, href]) => `<xhtml:link rel="alternate" hreflang="${language}" href="${escapeHtml(href)}"/>`).join('');
    const date = changed ? `<lastmod>${new Date(changed).toISOString()}</lastmod>` : '';
    return [both.en, both.fr].map((address) => `<url><loc>${escapeHtml(address)}</loc>${date}${alternates}</url>`);
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join('\n')}\n</urlset>\n`;
}

/** Sellers write names and descriptions, so they must not be able to add lines or links of their own. */
const plain = (text: string) => text.replace(/\s+/g, ' ').replace(/[[\]()<>]/g, '').trim();

export function llmsText(site: string, items: ListedProduct[]): string {
  const products = items.map(({ product, seller, currency }) =>
    `- [${plain(product.name)}](${site}${productPath(product)}): ${words.en.money(product.price, currency)}, ${product.inventory > 0 ? 'in stock' : 'out of stock'}. ${seller ? `Made by ${plain(seller)}. ` : ''}${plain(shorten(product.shortDescription || product.description, 300))}`);
  return [
    '# Hearth & Hand',
    '',
    '> An online marketplace for handmade and small-batch goods from independent makers. Each seller prices in US or Canadian dollars, and buyers pay in that currency. The site is in English and French.',
    '',
    `- ${shippingLine('en')}`,
    '- Shoppers can buy from several sellers in one order.',
    '- Delivery addresses in Canada and the United States are accepted. Tax is worked out at checkout.',
    '',
    '## Pages',
    '',
    `- [Home](${site}/)`,
    `- [All products](${site}/products)`,
    `- [French home page](${site}/fr)`,
    '',
    '## Products',
    '',
    ...products,
    '',
  ].join('\n');
}
