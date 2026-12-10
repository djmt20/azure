import { app } from '@azure/functions';
import { emptyQuerySchema } from '../../../shared/schemas/validation.js';
import type { Seller } from '../../../shared/types/entities.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateQuery } from '../middleware/validateRequest.js';
import { getOrCreateCart, listCartItems } from '../services/marketplace.js';
import { getServices } from '../services/registry.js';

app.http('getCart', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'cart',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const cart = await getOrCreateCart(database, user.id);
    const items = await listCartItems(database, cart.id);
    const detailedItems = await Promise.all(items.map(async (item) => {
      const seller = await database.findById<Seller>('sellers', item.product.sellerId);
      return {
        ...item,
        product: { ...item.product, sellerName: seller?.displayName ?? 'Independent maker' },
      };
    }));
    return {
      status: 200,
      jsonBody: {
        cart: { ...cart, items: detailedItems, total: detailedItems.reduce((sum, item) => sum + item.lineTotal, 0) },
      },
    };
  }),
});
