import { app } from '@azure/functions';
import { randomUUID } from 'node:crypto';
import { addCartItemSchema, emptyQuerySchema } from '../../../shared/schemas/validation.js';
import type { CartItem, Product } from '../../../shared/types/entities.js';
import { NotFoundError } from '../errors/errorTypes.js';
import { requireShopper } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateQuery } from '../middleware/validateRequest.js';
import { getOrCreateCart, listCartItems } from '../services/marketplace.js';
import { getServices } from '../services/registry.js';
import { resolveLine } from '../services/variants.js';

app.http('addCartItem', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'cart/items',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const input = await validateBody(request, addCartItemSchema);
    const { auth, database } = getServices();
    const user = requireShopper(request, auth);
    const product = await database.findById<Product>('products', input.productId);
    if (!product || !product.isActive) throw new NotFoundError('Product', input.productId);
    const { variantId } = await resolveLine(database, product, input.variantId);
    const cart = await getOrCreateCart(database, user.id);
    const existing = await database.findOne<CartItem>('cartItems', { cartId: cart.id, productId: product.id, variantId });
    if (existing) {
      await database.update<CartItem>('cartItems', existing.id, { quantity: existing.quantity + input.quantity });
    } else {
      const now = new Date().toISOString();
      await database.create<CartItem>('cartItems', {
        id: randomUUID(), cartId: cart.id, productId: product.id, variantId,
        quantity: input.quantity, createdAt: now, updatedAt: now,
      });
    }
    const items = await listCartItems(database, cart.id);
    return {
      status: 200,
      jsonBody: { cart: { ...cart, items, total: items.reduce((sum, item) => sum + item.lineTotal, 0) } },
    };
  }),
});
