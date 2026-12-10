import { app } from '@azure/functions';
import { z } from 'zod';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateParams } from '../middleware/validateRequest.js';
import { getOrCreateCart, listCartItems } from '../services/marketplace.js';
import { getServices } from '../services/registry.js';
import type { Seller } from '../../../shared/types/entities.js';

const productParamsSchema = z.object({ productId: z.string().uuid() });

app.http('removeCartItem', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'cart/items/{productId}',
  handler: httpHandler(async (request) => {
    const { productId } = validateParams(request.params, productParamsSchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const cart = await getOrCreateCart(database, user.id);
    const item = await database.findOne<{ id: string }>('cartItems', { cartId: cart.id, productId });
    if (item) await database.delete('cartItems', item.id);
    const items = await listCartItems(database, cart.id);
    const detailedItems = await Promise.all(items.map(async (entry) => {
      const seller = await database.findById<Seller>('sellers', entry.product.sellerId);
      return {
        ...entry,
        product: { ...entry.product, sellerName: seller?.displayName ?? 'Independent maker' },
      };
    }));
    return {
      status: 200,
      jsonBody: {
        cart: { ...cart, items: detailedItems, total: detailedItems.reduce((sum, entry) => sum + entry.lineTotal, 0) },
      },
    };
  }),
});
