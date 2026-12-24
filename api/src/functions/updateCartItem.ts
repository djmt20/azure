import { app } from '@azure/functions';
import { z } from 'zod';
import { updateCartItemSchema } from '../../../shared/schemas/validation.js';
import type { CartItem, Product } from '../../../shared/types/entities.js';
import { NotFoundError, ValidationError } from '../errors/errorTypes.js';
import { requireShopper } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validateRequest.js';
import { getOrCreateCart, listCartItems } from '../services/marketplace.js';
import { getServices } from '../services/registry.js';
import { resolveLine } from '../services/variants.js';

const productParamsSchema = z.object({ productId: z.string().uuid() });
/** Which variant of the product, for a product that has them. */
const lineQuerySchema = z.object({ variantId: z.string().uuid().optional() }).strict();

app.http('updateCartItem', {
  methods: ['PUT'],
  authLevel: 'anonymous',
  route: 'cart/items/{productId}',
  handler: httpHandler(async (request) => {
    const { productId } = validateParams(request.params, productParamsSchema);
    const input = await validateBody(request, updateCartItemSchema);
    const { auth, database } = getServices();
    const user = requireShopper(request, auth);
    const cart = await getOrCreateCart(database, user.id);
    const { variantId = null } = validateQuery(request, lineQuerySchema);
    const item = await database.findOne<CartItem>('cartItems', { cartId: cart.id, productId, variantId });
    if (!item) throw new NotFoundError('Cart item', productId);
    const product = await database.findById<Product>('products', productId);
    if (!product) throw new NotFoundError('Product', productId);
    const { inventory } = await resolveLine(database, product, variantId);
    if (input.quantity > item.quantity && input.quantity > inventory) {
      throw new ValidationError(`Only ${inventory} units are available.`);
    }
    await database.update<CartItem>('cartItems', item.id, { quantity: input.quantity });
    const items = await listCartItems(database, cart.id);
    return {
      status: 200,
      jsonBody: { cart: { ...cart, items, total: items.reduce((sum, entry) => sum + entry.lineTotal, 0) } },
    };
  }),
});