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
import { findSellerForUser } from '../services/marketplace.js';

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
    return { status: 200, jsonBody: { items: products, total: products.length } };
  }),
});

app.http('createSellerProduct', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'seller/products',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const input = await validateBody(request, sellerProductSchema);
    const { seller, database } = await requireSeller(request);
    if (!seller) throw new ForbiddenError('Admins cannot create a product without selecting a seller');
    const slugOwner = await database.findOne<Product>('products', { slug: input.slug });
    if (slugOwner) throw new ConflictError('That product slug is already in use');
    const now = new Date().toISOString();
    const product = await database.create<Product>('products', {
      id: randomUUID(),
      sellerId: seller.id,
      ...input,
      imageUrl: input.imageUrl || undefined,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    return { status: 201, jsonBody: { product } };
  }),
});

app.http('updateSellerProduct', {
  methods: ['PATCH'],
  authLevel: 'anonymous',
  route: 'seller/products/{id}',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { id } = validateParams(request.params, productIdParamsSchema);
    const input = await validateBody(request, sellerProductSchema);
    const { seller, user, database } = await requireSeller(request);
    const product = await database.findById<Product>('products', id);
    if (!product) throw new NotFoundError('Product', id);
    if (product.sellerId !== seller?.id && user.role !== 'admin') throw new ForbiddenError('This product belongs to another seller');
    const slugOwner = await database.findOne<Product>('products', { slug: input.slug });
    if (slugOwner && slugOwner.id !== id) throw new ConflictError('That product slug is already in use');
    const updated = await database.update<Product>('products', id, {
      ...input,
      imageUrl: input.imageUrl || undefined,
    });
    return { status: 200, jsonBody: { product: updated } };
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
    await database.update<Product>('products', id, { isActive: false });
    return { status: 204 };
  }),
});
