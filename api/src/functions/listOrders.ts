import { app } from '@azure/functions';
import { paginationSchema } from '../../../shared/schemas/validation.js';
import type { Order } from '../../../shared/types/entities.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateQuery } from '../middleware/validateRequest.js';
import { getServices } from '../services/registry.js';

app.http('listOrders', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'orders',
  handler: httpHandler(async (request) => {
    const pagination = validateQuery(request, paginationSchema);
    const limit = pagination.limit ?? 20;
    const offset = pagination.offset ?? 0;
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const all = await database.findAll<Order>('orders', {
      filter: { userId: user.id }, orderBy: 'createdAt', orderDirection: 'desc',
    });
    const orders = await Promise.all(all.slice(offset, offset + limit).map(async (order) => {
      const items = await database.findAll<{ productName: string; quantity: number }>('orderItems', {
        filter: { orderId: order.id },
      });
      // A request is between the seller and the marketplace until it is approved.
      return { ...order, refundRequestedAt: undefined, items };
    }));
    return {
      status: 200,
      jsonBody: { items: orders, total: all.length },
    };
  }),
});
