import { lineName } from './variants.js';
import type { Order, OrderItem, Seller, User } from '../../../shared/types/entities.js';
import type { IDatabaseService } from './database.js';
import type { OrderSummary } from './emailText.js';
import { admins, notify, type Recipient } from './notify.js';
import { getPublicAppUrl } from './payments.js';

async function summarize(database: IDatabaseService, order: Order): Promise<OrderSummary> {
  const items = await database.findAll<OrderItem>('orderItems', { filter: { orderId: order.id } });
  return {
    id: order.id,
    items: items.map((item) => `${lineName(item.productName, item.variantLabel)} × ${item.quantity}`).join(', '),
    total: order.total,
    currency: order.currency,
    link: `${getPublicAppUrl()}/seller/dashboard?view=orders`,
  };
}

async function sellerOf(database: IDatabaseService, order: Order): Promise<Recipient[]> {
  const seller = await database.findById<Seller>('sellers', order.sellerId);
  const user = seller && await database.findById<User>('users', seller.userId);
  return user ? [user] : [];
}

export function emailRefundRequested(database: IDatabaseService, order: Order): Promise<void> {
  return notify('refund-requested', { orderId: order.id }, async () => {
    const seller = await database.findById<Seller>('sellers', order.sellerId);
    const summary = await summarize(database, order);
    return { to: await admins(database), compose: (wording) => wording.refundRequested(summary, seller?.displayName) };
  });
}

export function emailRefundApproved(database: IDatabaseService, order: Order): Promise<void> {
  return notify('refund-approved', { orderId: order.id }, async () => {
    const summary = await summarize(database, order);
    return {
      to: await sellerOf(database, order),
      compose: (wording) => wording.refundApproved(summary, {
        amount: order.refundedTotal ?? 0,
        payoutTakenBack: order.payoutStatus === 'reversed',
        cancelled: order.status === 'cancelled',
      }),
    };
  });
}

export function emailRefundDeclined(database: IDatabaseService, order: Order): Promise<void> {
  return notify('refund-declined', { orderId: order.id }, async () => {
    const summary = await summarize(database, order);
    return { to: await sellerOf(database, order), compose: (wording) => wording.refundDeclined(summary) };
  });
}
