import { app, type HttpRequest } from '@azure/functions';
import { emptyQuerySchema, orderIdParamsSchema } from '../../../shared/schemas/validation.js';
import type { Order } from '../../../shared/types/entities.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateParams, validateQuery } from '../middleware/validateRequest.js';
import type { IDatabaseService } from '../services/database.js';
import { findSellerForUser } from '../services/marketplace.js';
import { getStripeClient } from '../services/payments.js';
import { emailRefundApproved, emailRefundDeclined, emailRefundRequested } from '../services/refundEmails.js';
import { refundOrder } from '../services/refunds.js';
import { getServices } from '../services/registry.js';

async function findOrder(request: HttpRequest): Promise<{ order: Order; isAdmin: boolean; database: IDatabaseService }> {
  validateQuery(request, emptyQuerySchema);
  const { id } = validateParams(request.params, orderIdParamsSchema);
  const { auth, database } = getServices();
  const user = requireUser(request, auth);
  const isAdmin = user.role === 'admin';
  const seller = isAdmin ? null : await findSellerForUser(database, user);
  if (!isAdmin && !seller) throw new ForbiddenError('A seller profile is required');
  const order = await database.findById<Order>('orders', id);
  if (!order) throw new NotFoundError('Order', id);
  if (!isAdmin && order.sellerId !== seller?.id) throw new ForbiddenError();
  return { order, isAdmin, database };
}

/** An admin's call refunds the order. A seller's call only asks an admin to. */
app.http('refundSellerOrder', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'seller/orders/{id}/refund',
  handler: httpHandler(async (request) => {
    const { order, isAdmin, database } = await findOrder(request);
    if (isAdmin) {
      const refunded = await refundOrder({ database, stripe: getStripeClient(), order });
      if (order.paymentStatus !== 'refunded') await emailRefundApproved(database, refunded);
      return { status: 200, jsonBody: { order: refunded } };
    }
    if (order.paymentStatus !== 'paid') throw new ConflictError('This order can no longer be refunded, or its refund is already under way');
    if (!order.stripePaymentIntentId) throw new ConflictError('This order has no Stripe payment to refund');
    if (order.refundRequestedAt) return { status: 202, jsonBody: { order } };
    const requested = await database.update<Order>('orders', order.id, { refundRequestedAt: new Date().toISOString() });
    await emailRefundRequested(database, order);
    return { status: 202, jsonBody: { order: requested } };
  }),
});

/** An admin declines a request, or the seller withdraws it. */
app.http('cancelRefundRequest', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'seller/orders/{id}/refund',
  handler: httpHandler(async (request) => {
    const { order, isAdmin, database } = await findOrder(request);
    if (order.paymentStatus !== 'paid' || !order.refundRequestedAt) {
      throw new ConflictError('This order has no refund request waiting');
    }
    const updated = await database.update<Order>('orders', order.id, { refundRequestedAt: undefined });
    if (isAdmin) await emailRefundDeclined(database, order);
    return { status: 200, jsonBody: { order: updated } };
  }),
});
