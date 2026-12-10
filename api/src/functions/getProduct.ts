import { app } from '@azure/functions';
import { productSlugParamsSchema } from '../../../shared/schemas/validation.js';
import type { Product, Seller } from '../../../shared/types/entities.js';
import { NotFoundError } from '../errors/errorTypes.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';

app.http('getProduct', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'products/{slug}',
  handler: httpHandler(async (request) => {
    const { slug } = validateParams(request.params, productSlugParamsSchema);
    const { database } = getServices();
    const product = await database.findOne<Product>('products', { slug, isActive: true });
    if (!product) throw new NotFoundError('Product', slug);
    const seller = await database.findById<Seller>('sellers', product.sellerId);
    return { status: 200, jsonBody: { product: { ...product, sellerName: seller?.displayName ?? 'Independent maker' }, seller } };
  }),
});
