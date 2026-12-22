import { app } from '@azure/functions';
import { productSlugParamsSchema } from '../../../shared/schemas/validation.js';
import type { Product, Seller } from '../../../shared/types/entities.js';
import { NotFoundError } from '../errors/errorTypes.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';
import { activeVariants, describeVariants } from '../services/variants.js';

app.http('getProduct', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'products/{slug}',
  handler: httpHandler(async (request) => {
    const { slug } = validateParams(request.params, productSlugParamsSchema);
    const { database } = getServices();
    const product = await database.findOne<Product>('products', { slug, isActive: true });
    if (!product) throw new NotFoundError('Product', slug);
    const [seller, variants] = await Promise.all([database.findById<Seller>('sellers', product.sellerId), activeVariants(database, product.id)]);
    return { status: 200, jsonBody: { product: { ...describeVariants(product, variants.get(product.id)), sellerName: seller?.displayName ?? 'Independent maker', currency: seller?.currency ?? 'usd' }, seller } };
  }),
});
