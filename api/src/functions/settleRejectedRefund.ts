import { app } from '@azure/functions';
import { emptyQuerySchema, orderIdParamsSchema } from '../../../shared/schemas/validation.js';
import type { Order } from '../../../shared/types/entities.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateParams, validateQuery } from '../middleware/validateRequest.js';
import { getLogger } from '../logger.js';
import { getServices } from '../services/registry.js';

/** Closes an order after the marketplace has paid back a buyer whose bank rejected the refund. */
app.http('settleRejectedRefund', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'seller/orders/{id}/refund/settled',
  handler: httpHandler(async (request) => {
    validateQuery(request, emptyQuerySchema);
    const { id } = validateParams(request.params, orderIdParamsSchema);
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    // The rejected money returns to the marketplace, so only an admin can say it was paid out.
    if (user.role !== 'admin') throw new ForbiddenError('Only an admin can mark a rejected refund as repaid');
    const order = await database.findById<Order>('orders', id);
    if (!order) throw new NotFoundError('Order', id);
    if (order.paymentStatus !== 'refund_failed') throw new ConflictError('This order has no rejected refund to settle');
    getLogger('refunds').info({ orderId: id, adminId: user.id, rejectedRefundId: order.stripeRefundId }, 'Rejected refund marked as repaid');
    // Without the refund ID, a repeated refund.failed event cannot reopen the order.
    const settled = await database.update<Order>('orders', id, { paymentStatus: 'refunded', stripeRefundId: undefined });
    return { status: 200, jsonBody: { order: settled } };
  }),
});
