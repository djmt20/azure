import { app } from '@azure/functions';
import { emptyQuerySchema, orderIdParamsSchema } from '../../../shared/schemas/validation.js';
import type { Order } from '../../../shared/types/entities.js';
import { ForbiddenError, NotFoundError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateParams, validateQuery } from '../middleware/validateRequest.js';
import { findSellerForUser } from '../services/marketplace.js';
import { getStripeClient } from '../services/payments.js';
import { refundOrder } from '../services/refunds.js';
import { getServices } from '../services/registry.js';

app.http('refundSellerOrder', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'seller/orders/{id}/refund',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { id } = validateParams(request.params, orderIdParamsSchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const seller = user.role === 'admin' ? null : await findSellerForUser(database, user);
    if (user.role !== 'admin' && !seller) throw new ForbiddenError('A seller profile is required');
    const order = await database.findById<Order>('orders', id);
    if (!order) throw new NotFoundError('Order', id);
    if (order.sellerId !== seller?.id && user.role !== 'admin') throw new ForbiddenError();
    const refunded = await refundOrder({ database, stripe: getStripeClient(), order });
    return { status: 200, jsonBody: { order: refunded } };
  }),
});
