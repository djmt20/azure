import type { Order, OrderItem, Seller, User } from '../../../shared/types/entities.js';
import type { IDatabaseService } from './database.js';
import { adminEmails, notify } from './notify.js';
import { getPublicAppUrl } from './payments.js';

const dollars = (amount: number) => `$${amount.toFixed(2)}`;

async function describe(database: IDatabaseService, order: Order): Promise<string> {
  const items = await database.findAll<OrderItem>('orderItems', { filter: { orderId: order.id } });
  return [
    `Order: ${order.id}`,
    `Items: ${items.map((item) => `${item.productName} × ${item.quantity}`).join(', ')}`,
    `Price: ${dollars(order.total)} before shipping and tax`,
  ].join('\n');
}

const ordersPage = () => `${getPublicAppUrl()}/seller/dashboard?view=orders`;
const reference = (order: Order) => order.id.slice(0, 8);

async function sellerEmail(database: IDatabaseService, order: Order): Promise<string[]> {
  const seller = await database.findById<Seller>('sellers', order.sellerId);
  const user = seller && await database.findById<User>('users', seller.userId);
  return user ? [user.email] : [];
}

export function emailRefundRequested(database: IDatabaseService, order: Order): Promise<void> {
  return notify('refund-requested', { orderId: order.id }, async () => {
    const seller = await database.findById<Seller>('sellers', order.sellerId);
    return {
      to: await adminEmails(database),
      subject: `Refund request for order ${reference(order)}`,
      text: `${seller?.displayName ?? 'A seller'} has asked to refund an order. Nothing is refunded until you approve it.\n\n${await describe(database, order)}\n\nSign in as an admin to approve or decline it:\n${ordersPage()}\n`,
    };
  });
}

export function emailRefundApproved(database: IDatabaseService, order: Order): Promise<void> {
  return notify('refund-approved', { orderId: order.id }, async () => ({
    to: await sellerEmail(database, order),
    subject: `Order ${reference(order)} was refunded`,
    text: `The marketplace refunded the buyer ${dollars(order.refundedTotal ?? 0)}, including shipping and tax.${order.payoutStatus === 'reversed' ? ' Your payout for this order was taken back from your Stripe balance.' : ''}${order.status === 'cancelled' ? ' The order is cancelled, so please do not ship it. Its items are back in stock.' : ''}\n\n${await describe(database, order)}\n\nSee your orders:\n${ordersPage()}\n`,
  }));
}

export function emailRefundDeclined(database: IDatabaseService, order: Order): Promise<void> {
  return notify('refund-declined', { orderId: order.id }, async () => ({
    to: await sellerEmail(database, order),
    subject: `Refund request for order ${reference(order)} was declined`,
    text: `The marketplace declined your request to refund this order. No money has moved, and your payout is unchanged.\n\n${await describe(database, order)}\n\nSee your orders:\n${ordersPage()}\n`,
  }));
}
