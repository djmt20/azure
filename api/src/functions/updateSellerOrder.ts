import { app } from '@azure/functions';
import { orderIdParamsSchema, updateOrderSchema } from '../../../shared/schemas/validation.js';
import type { Order } from '../../../shared/types/entities.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateBody, validateParams } from '../middleware/validateRequest.js';
import { findSellerForUser } from '../services/marketplace.js';
import { getServices } from '../services/registry.js';

app.http('updateSellerOrder', {
  methods: ['PATCH'],
  authLevel: 'anonymous',
  route: 'seller/orders/{id}',
  handler: httpHandler(async (request) => {
    const { id } = validateParams(request.params, orderIdParamsSchema);
    const input = await validateBody(request, updateOrderSchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const seller = user.role === 'admin' ? null : await findSellerForUser(database, user);
    if (user.role !== 'admin' && !seller) throw new ForbiddenError('A seller profile is required');
    const order = await database.findById<Order>('orders', id);
    if (!order) throw new NotFoundError('Order', id);
    if (order.sellerId !== seller?.id && user.role !== 'admin') throw new ForbiddenError();
    if (order.paymentStatus === 'refunding' || order.paymentStatus === 'refunded') {
      throw new ConflictError('This order has been refunded, so its status can no longer change');
    }
    const updated = await database.update<Order>('orders', id, {
      status: input.status,
      ...(input.trackingNumber ? { trackingNumber: input.trackingNumber } : {}),
    });
    return { status: 200, jsonBody: { order: updated } };
  }),
});
