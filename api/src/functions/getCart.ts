import { app } from '@azure/functions';
import { emptyQuerySchema } from '../../../shared/schemas/validation.js';
import { requireShopper } from '../middleware/authenticate.js';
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
    const user = requireShopper(request, auth);
    const cart = await getOrCreateCart(database, user.id);
    const items = await listCartItems(database, cart.id);
    return {
      status: 200,
      jsonBody: {
        cart: { ...cart, items, total: items.reduce((sum, item) => sum + item.lineTotal, 0) },
      },
    };
  }),
});
