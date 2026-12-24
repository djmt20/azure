import { app } from '@azure/functions';
import { z } from 'zod';
import { requireShopper } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateParams, validateQuery } from '../middleware/validateRequest.js';
import { getOrCreateCart, listCartItems } from '../services/marketplace.js';
import { getServices } from '../services/registry.js';

const productParamsSchema = z.object({ productId: z.string().uuid() });
/** Which variant of the product, for a product that has them. */
const lineQuerySchema = z.object({ variantId: z.string().uuid().optional() }).strict();

app.http('removeCartItem', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'cart/items/{productId}',
  handler: httpHandler(async (request) => {
    const { productId } = validateParams(request.params, productParamsSchema);
    const { auth, database } = getServices();
    const user = requireShopper(request, auth);
    const cart = await getOrCreateCart(database, user.id);
    const { variantId = null } = validateQuery(request, lineQuerySchema);
    const item = await database.findOne<{ id: string }>('cartItems', { cartId: cart.id, productId, variantId });
    if (item) await database.delete('cartItems', item.id);
    const items = await listCartItems(database, cart.id);
    return {
      status: 200,
      jsonBody: {
        cart: { ...cart, items, total: items.reduce((sum, entry) => sum + entry.lineTotal, 0) },
      },
    };
  }),
});
