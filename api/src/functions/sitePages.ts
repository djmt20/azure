import { app, type HttpRequest, type HttpResponseInit } from '@azure/functions';
import type { Language, Product, Seller } from '../../../shared/types/entities.js';
import { getLogger } from '../logger.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { getPublicAppUrl } from '../services/payments.js';
import { getServices } from '../services/registry.js';
import { activeVariants } from '../services/variants.js';
import { describeListing, findableProducts, listPage, llmsText, messagePage, productPage, sitemap } from '../services/sitePages.js';

const logger = getLogger('site-pages');
const TEMPLATE_LIFETIME_MS = 30_000;
let template: { html: string; readAt: number } | undefined;

/** The website's own empty page. It names the current scripts, so it is read again soon after a release. */
async function getTemplate(): Promise<string> {
  if (template && Date.now() - template.readAt < TEMPLATE_LIFETIME_MS) return template.html;
  try {
    const response = await fetch(process.env.SITE_TEMPLATE_URL || `${getPublicAppUrl()}/app.html`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`The website answered ${response.status}`);
    template = { html: await response.text(), readAt: Date.now() };
  } catch (error) {
    if (!template) throw error;
    logger.warn({ error: String(error) }, 'Using an older copy of the website page');
  }
  return template.html;
}

/** The hosting sends these page addresses here and passes the one the visitor asked for in a header. */
function requestedPage(request: HttpRequest): { language: Language; slug?: string } | null {
  try {
    const { pathname } = new URL(request.headers.get('x-ms-original-url') ?? '', 'http://site.invalid');
    const match = /^(\/fr)?\/products(?:\/([^/]+))?\/?$/.exec(pathname);
    return match && { language: match[1] ? 'fr' : 'en', slug: match[2] && decodeURIComponent(match[2]) };
  } catch {
    return null;
  }
}

const html = (status: number, body: string): HttpResponseInit => ({
  status, body, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
});
const file = (type: string, body: string): HttpResponseInit => ({
  status: 200, body, headers: { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'public, max-age=3600' },
});

app.http('sitePage', {
  methods: ['GET', 'HEAD'],
  authLevel: 'anonymous',
  route: 'site/page',
  handler: httpHandler(async (request) => {
    const shell = await getTemplate();
    const requested = requestedPage(request);
    if (!requested) return html(404, messagePage(shell, 'en', 'gone'));
    const { language, slug } = requested;
    try {
      const { database } = getServices();
      if (!slug) return html(200, listPage(shell, getPublicAppUrl(), language, await findableProducts(database)));
      const product = await database.findOne<Product>('products', { slug, isActive: true });
      if (!product) return html(404, messagePage(shell, language, 'gone'));
      const [seller, findable, variants] = await Promise.all([
        database.findById<Seller>('sellers', product.sellerId),
        findableProducts(database),
        activeVariants(database, product.id),
      ]);
      const others = findable.filter((item) => item.product.id !== product.id).slice(0, 6);
      return html(200, productPage(shell, getPublicAppUrl(), language, describeListing(product, seller), others, variants.get(product.id)));
    } catch (error) {
      // The page can still open and try again by itself. The status tells crawlers to come back later.
      logger.error({ error: String(error) }, 'A page could not be prepared');
      return html(503, messagePage(shell, language, 'unavailable'));
    }
  }),
});

app.http('siteMap', {
  methods: ['GET', 'HEAD'],
  authLevel: 'anonymous',
  route: 'site/sitemap',
  handler: httpHandler(async () => file('application/xml', sitemap(getPublicAppUrl(), await findableProducts(getServices().database)))),
});

app.http('siteGuide', {
  methods: ['GET', 'HEAD'],
  authLevel: 'anonymous',
  route: 'site/llms',
  handler: httpHandler(async () => file('text/plain', llmsText(getPublicAppUrl(), await findableProducts(getServices().database)))),
});
