import { app } from '@azure/functions';
import { paginationSchema } from '../../../shared/schemas/validation.js';
import type { Order, Seller, User } from '../../../shared/types/entities.js';
import { ForbiddenError } from '../errors/errorTypes.js';
import { requireUser } from '../middleware/authenticate.js';
import { httpHandler } from '../middleware/httpHandler.js';
import { validateQuery } from '../middleware/validateRequest.js';
import { findSellerForUser } from '../services/marketplace.js';
import { getServices } from '../services/registry.js';

app.http('listSellerOrders', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'seller/orders',
  handler: httpHandler(async (request) => {
    const pagination = validateQuery(request, paginationSchema);
    const limit = pagination.limit ?? 20;
    const offset = pagination.offset ?? 0;
    const { auth, database } = getServices();
    const user = requireUser(request, auth);
    const seller = user.role === 'admin' ? null : await findSellerForUser(database, user);
    if (user.role !== 'admin' && !seller) throw new ForbiddenError('A seller profile is required');
    const orders = await database.findAll<Order>('orders', {
      filter: seller ? { sellerId: seller.id } : {}, orderBy: 'createdAt', orderDirection: 'desc',
    });
    // Requests waiting for an admin come first, so that none is missed further down the list.
    const waiting = (order: Order) => Number(order.paymentStatus === 'paid' && Boolean(order.refundRequestedAt));
    if (!seller) orders.sort((a, b) => waiting(b) - waiting(a));
    const detailedOrders = await Promise.all(orders.slice(offset, offset + limit).map(async (order) => {
      const [buyer, orderSeller, items] = await Promise.all([
        database.findById<User>('users', order.userId),
        seller ?? database.findById<Seller>('sellers', order.sellerId),
        database.findAll<{ productName: string; quantity: number }>('orderItems', { filter: { orderId: order.id } }),
      ]);
      return { ...order, buyerName: buyer?.displayName ?? 'Marketplace customer', sellerName: orderSeller?.displayName ?? '', items };
    }));
    return {
      status: 200,
      // An admin sees every seller, so has no currency of their own.
      jsonBody: { items: detailedOrders, total: orders.length, storefrontName: seller?.displayName ?? 'All sellers', storefrontCurrency: seller?.currency ?? null, storefrontContactName: seller?.contactName ?? null },
    };
  }),
});
