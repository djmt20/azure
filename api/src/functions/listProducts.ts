import { app } from '@azure/functions';
import { productSearchSchema } from '../../../shared/schemas/validation.js';
import type { Product } from '../../../shared/types/entities.js';
import { sellerDetails } from '../services/marketplace.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateQuery } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';
import { withVariants } from '../services/variants.js';

app.http('listProducts', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'products',
  handler: httpHandler(async (request) => {
    const query = validateQuery(request, productSearchSchema);
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    const { database } = getServices();
    const products = await database.findAll<Product>('products', {
      filter: { isActive: true },
      orderBy: 'createdAt',
      orderDirection: 'desc',
    });
    const filtered = products.filter((product) =>
      (!query.category || product.category.toLowerCase() === query.category.toLowerCase()) &&
      (!query.sellerId || product.sellerId === query.sellerId) &&
      (!query.q || `${product.name} ${product.shortDescription ?? ''} ${product.description} ${product.category}`.toLowerCase().includes(query.q.toLowerCase())),
    );
    const categories = [...new Set(filtered.map((product) => product.category))].sort();
    const details = sellerDetails(database);
    const items = await Promise.all((await withVariants(database, filtered.slice(offset, offset + limit))).map(
      async (product) => ({ ...product, ...await details(product.sellerId) }),
    ));
    return {
      status: 200,
      jsonBody: {
        items,
        total: filtered.length,
        facets: { categories },
      },
    };
  }),
});
