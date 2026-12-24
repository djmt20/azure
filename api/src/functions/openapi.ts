import { app } from '@azure/functions';
import { emptyQuerySchema } from '../../../shared/schemas/validation.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateQuery } from '../middleware/validateRequest.js';

const openApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Marketplace API', version: '1.0.0' },
  servers: [{ url: '/api' }],
  paths: {
    '/health': { get: { summary: 'Service health', responses: { '200': { description: 'Health status' }, '503': { description: 'Service unavailable' } } } },
    '/auth/register': { post: { summary: 'Register shopper', responses: { '201': { description: 'Account created' }, '409': { description: 'Email already registered' } } } },
    '/auth/login': { post: { summary: 'Login', responses: { '200': { description: 'Session created' }, '401': { description: 'Invalid credentials' } } } },
    '/auth/me': { get: { summary: 'Current user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Current user' } } } },
    '/auth/language': { put: { summary: 'Save the language for emails', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Language saved' } } } },
    '/auth/password-reset': { post: { summary: 'Email a link to reset the password; the same answer whether or not the account exists', responses: { '202': { description: 'Accepted' } } } },
    '/auth/password-reset/confirm': { post: { summary: 'Set a new password with the emailed link\'s code, and sign in', responses: { '200': { description: 'Password changed; a new session' }, '400': { description: 'The link has expired or was already used' } } } },
    '/manage/sellers': { get: { summary: 'List every seller with their account name and email (admins only)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Seller list' }, '403': { description: 'Admins only' } } } },
    '/manage/sellers/{id}/fee': { put: { summary: 'Set a seller\'s fee as a percentage, or null for the default (admins only)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Fee saved' }, '403': { description: 'Admins only' }, '404': { description: 'Seller not found' }, '422': { description: 'Not a percentage from 0 to 99.99 with at most two decimals' } } } },
    '/sellers': { post: { summary: 'Create or update seller profile', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Seller created' } } } },
    '/products': { get: { summary: 'Search products', responses: { '200': { description: 'Product results' } } } },
    '/products/{slug}': { get: { summary: 'Get product detail', responses: { '200': { description: 'Product detail, with its options and a price and inventory for each variant' }, '404': { description: 'Product not found' } } } },
    '/cart/items': { post: { summary: 'Add product to cart; a product with variants needs variantId', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Cart updated' } } } },
    // A product with variants has a cart line per variant, chosen with ?variantId=.
    '/cart/items/{productId}': {
      put: { summary: 'Set cart item quantity', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Cart updated' }, '404': { description: 'Cart item not found' }, '422': { description: 'Quantity exceeds available inventory' } } },
      delete: { summary: 'Remove product from cart', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Cart updated' } } },
    },
    '/manage/sellers/{id}/contact': { put: { summary: 'Set the person to contact about a storefront; empty clears it (admins only)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Contact name saved' }, '403': { description: 'Admins only' }, '404': { description: 'Seller not found' } } } },
    '/seller/email-verification': { get: { summary: 'Whether the account\'s email address is confirmed, which a new seller needs', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Address and status' } } } },
    '/seller/email-verification/send': { post: { summary: 'Email a 6-digit code to the account\'s address (15 minutes, five an hour)', security: [{ bearerAuth: [] }], responses: { '202': { description: 'Code sent' }, '429': { description: 'Too many codes' } } } },
    '/seller/email-verification/confirm': { post: { summary: 'Confirm the account\'s email address with the latest code', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Address confirmed' }, '400': { description: 'Wrong, expired or used code' } } } },
    '/seller/contact': { put: { summary: 'Set the person to contact about the seller\'s storefront; empty clears it', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Contact name saved' }, '403': { description: 'Seller profile required' } } } },
    '/seller/currency': { put: { summary: 'Set the currency of the seller\'s prices (usd or cad)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Currency saved' }, '403': { description: 'Seller profile required' } } } },
    '/checkout': { post: { summary: 'Complete checkout; a cart in two currencies pays one at a time, named by currency', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Order created' }, '402': { description: 'Payment unavailable or declined' } } } },
    '/orders': { get: { summary: 'List shopper orders', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Order list' } } } },
    '/seller/orders': { get: { summary: 'List seller orders', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Seller order list' }, '403': { description: 'Seller profile required' } } } },
    '/seller/orders/{id}': { patch: { summary: 'Update fulfillment state', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Order updated' } } } },
    '/site/page': { get: { summary: 'Product page or list as HTML', responses: { '200': { description: 'Page' }, '404': { description: 'Product not available' }, '503': { description: 'Page could not be loaded' } } } },
    '/site/sitemap': { get: { summary: 'Sitemap for search engines', responses: { '200': { description: 'XML sitemap' } } } },
    '/site/llms': { get: { summary: 'Guide to the site for AI tools', responses: { '200': { description: 'Markdown text' } } } },
  },
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
  },
};

app.http('openapi', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'openapi',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    return { status: 200, jsonBody: openApiDocument };
  }),
});
