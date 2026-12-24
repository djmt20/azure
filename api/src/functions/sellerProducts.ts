import { app } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import {
  emptyQuerySchema,
  productIdParamsSchema,
  sellerProductSchema,
} from '../../../shared/schemas/validation.js';
import type { Product } from '../../../shared/types/entities.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';
import { findSellerForUser, sellerDetails } from '../services/marketplace.js';
import { getStripeClient, stripeOperation } from '../services/payments.js';
import { frenchDescription } from '../services/translation.js';
import { activeVariants, describeVariants, productSummary, saveVariants, withVariants } from '../services/variants.js';

/** The pictures in the order given, without empty boxes: the first becomes the main one, even if box one was left empty. */
function pictures({ imageUrl, extraImageUrls }: { imageUrl?: string; extraImageUrls: string[] }): Pick<Product, 'imageUrl' | 'extraImageUrls'> {
  const [main, ...extra] = [imageUrl ?? '', ...extraImageUrls].filter(Boolean);
  return { imageUrl: main, extraImageUrls: extra };
}

async function requireSeller(request: Parameters<typeof requireUser>[0]) {
  const { auth, database } = getServices();
  const user = requireUser(request, auth);
  if (user.role === 'admin') return { seller: null, user, database };
  const seller = await findSellerForUser(database, user);
  if (!seller) throw new ForbiddenError('A seller profile is required');
  return { seller, user, database };
}

app.http('listSellerProducts', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'seller/products',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { seller, database } = await requireSeller(request);
    const products = await database.findAll<Product>('products', {
      filter: seller ? { sellerId: seller.id, isActive: true } : { isActive: true },
      orderBy: 'createdAt',
      orderDirection: 'desc',
    });
    const details = sellerDetails(database);
    const items = await Promise.all((await withVariants(database, products)).map(async (product) => ({ ...product, ...await details(product.sellerId) })));
    return { status: 200, jsonBody: { items, total: products.length } };
  }),
});

app.http('createSellerProduct', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'seller/products',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { options, variants, ...fields } = await validateBody(request, sellerProductSchema);
    const input = { ...fields, ...productSummary(fields, variants) };
    const { seller, database } = await requireSeller(request);
    if (!seller) throw new ForbiddenError('Admins cannot create a product without selecting a seller');
    const slugOwner = await database.findOne<Product>('products', { slug: input.slug });
    if (slugOwner) throw new ConflictError('That product slug is already in use');
    if (!seller.stripeAccountId) throw new ForbiddenError('Complete Stripe onboarding before creating a product');
    const productId = randomUUID();
    // Products belong to the platform; metadata links each one to its seller's connected account.
    const stripeProduct = await stripeOperation(() => getStripeClient().products.create({
      name: input.name,
      description: input.shortDescription || input.description || undefined,
      default_price_data: { unit_amount: Math.round(input.price * 100), currency: seller.currency },
      metadata: { marketplace_product_id: productId, marketplace_seller_id: seller.id, connected_account_id: seller.stripeAccountId! },
    }, { idempotencyKey: `product-${productId}` }));
    const now = new Date().toISOString();
    const [descriptionFr, shortDescriptionFr] = await Promise.all([frenchDescription(input.description), frenchDescription(input.shortDescription)]);
    const product = await database.transaction(async (trx) => {
      const created = await trx.create<Product>('products', {
        id: productId,
        sellerId: seller.id,
        stripeProductId: stripeProduct.id,
        ...input,
        optionNames: options.map(({ name }) => name),
        descriptionFr,
        shortDescriptionFr,
        ...pictures(input),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      await saveVariants(trx, created.id, variants);
      return created;
    });
    return { status: 201, jsonBody: { product: { ...describeVariants(product, (await activeVariants(database, product.id)).get(product.id)), sellerName: seller.displayName, currency: seller.currency } } };
  }),
});

app.http('updateSellerProduct', {
  methods: ['PATCH'],
  authLevel: 'anonymous',
  route: 'seller/products/{id}',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { id } = validateParams(request.params, productIdParamsSchema);
    const { options, variants, ...fields } = await validateBody(request, sellerProductSchema);
    const input = { ...fields, ...productSummary(fields, variants) };
    const { seller, user, database } = await requireSeller(request);
    const product = await database.findById<Product>('products', id);
    if (!product) throw new NotFoundError('Product', id);
    if (product.sellerId !== seller?.id && user.role !== 'admin') throw new ForbiddenError('This product belongs to another seller');
    const slugOwner = await database.findOne<Product>('products', { slug: input.slug });
    if (slugOwner && slugOwner.id !== id) throw new ConflictError('That product slug is already in use');
    if (product.stripeProductId) {
      const stripeClient = getStripeClient();
      let defaultPrice: string | undefined;
      if (Number(product.price) !== input.price) {
        // Stripe prices are immutable, so changing a price creates a new default price. Checkout sends its
        // own amounts, so this one is only what the Stripe Dashboard shows.
        const { currency } = await sellerDetails(database)(product.sellerId);
        const price = await stripeOperation(() => stripeClient.prices.create({
          product: product.stripeProductId!, unit_amount: Math.round(input.price * 100), currency,
        }));
        defaultPrice = price.id;
      }
      await stripeOperation(() => stripeClient.products.update(product.stripeProductId!, {
        name: input.name, description: input.shortDescription || input.description, ...(defaultPrice ? { default_price: defaultPrice } : {}),
      }));
    }
    // Each description is translated again only when it changed.
    const french = (text: string, before: string | undefined, translation: string | null | undefined) =>
      ((before ?? '') === text && translation ? translation : frenchDescription(text));
    const [descriptionFr, shortDescriptionFr] = await Promise.all([
      french(input.description, product.description, product.descriptionFr),
      french(input.shortDescription, product.shortDescription, product.shortDescriptionFr),
    ]);
    const updated = await database.transaction(async (trx) => {
      const saved = await trx.update<Product>('products', id, {
        ...input,
        optionNames: options.map(({ name }) => name),
        descriptionFr,
        shortDescriptionFr,
        ...pictures(input),
      });
      await saveVariants(trx, id, variants);
      return saved!;
    });
    return { status: 200, jsonBody: { product: { ...describeVariants(updated, (await activeVariants(database, id)).get(id)), ...await sellerDetails(database)(updated.sellerId) } } };
  }),
});

app.http('deleteSellerProduct', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'seller/products/{id}',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { id } = validateParams(request.params, productIdParamsSchema);
    const { seller, user, database } = await requireSeller(request);
    const product = await database.findById<Product>('products', id);
    if (!product) throw new NotFoundError('Product', id);
    if (product.sellerId !== seller?.id && user.role !== 'admin') throw new ForbiddenError('This product belongs to another seller');
    if (product.stripeProductId) {
      await stripeOperation(() => getStripeClient().products.update(product.stripeProductId!, { active: false }));
    }
    await database.update<Product>('products', id, { isActive: false });
    return { status: 204 };
  }),
});
