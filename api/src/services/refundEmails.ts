import type { AdminUser, Order, OrderItem, Seller, User } from '../../../shared/types/entities.js';
import { getLogger } from '../logger.js';
import type { IDatabaseService } from './database.js';
import { sendEmail, type EmailMessage } from './email.js';
import { getPublicAppUrl } from './payments.js';

const dollars = (amount: number) => `$${amount.toFixed(2)}`;

/** The refund has already been requested or decided, so an email problem is logged and never passed on. */
async function send(kind: string, order: Order, compose: () => Promise<EmailMessage>): Promise<void> {
  const logger = getLogger('refund-emails');
  try {
    const message = await compose();
    if (message.to.length === 0) {
      logger.warn({ kind, orderId: order.id }, 'Refund email has nobody to go to');
    } else if (await sendEmail(message)) {
      logger.info({ kind, orderId: order.id }, 'Refund email sent');
    } else {
      logger.info({ kind, orderId: order.id }, 'Refund email skipped: EMAIL_ENDPOINT and EMAIL_FROM are not set');
    }
  } catch (error) {
    logger.error({ err: error, kind, orderId: order.id }, 'Refund email could not be sent');
  }
}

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
  return send('requested', order, async () => {
    const admins = await database.findAll<AdminUser>('adminUsers');
    const seller = await database.findById<Seller>('sellers', order.sellerId);
    return {
      to: admins.map((admin) => admin.email),
      subject: `Refund request for order ${reference(order)}`,
      text: `${seller?.displayName ?? 'A seller'} has asked to refund an order. Nothing is refunded until you approve it.\n\n${await describe(database, order)}\n\nSign in as an admin to approve or decline it:\n${ordersPage()}\n`,
    };
  });
}

export function emailRefundApproved(database: IDatabaseService, order: Order): Promise<void> {
  return send('approved', order, async () => ({
    to: await sellerEmail(database, order),
    subject: `Order ${reference(order)} was refunded`,
    text: `The marketplace refunded the buyer ${dollars(order.refundedTotal ?? 0)}, including shipping and tax.${order.payoutStatus === 'reversed' ? ' Your payout for this order was taken back from your Stripe balance.' : ''}${order.status === 'cancelled' ? ' The order is cancelled, so please do not ship it. Its items are back in stock.' : ''}\n\n${await describe(database, order)}\n\nSee your orders:\n${ordersPage()}\n`,
  }));
}

export function emailRefundDeclined(database: IDatabaseService, order: Order): Promise<void> {
  return send('declined', order, async () => ({
    to: await sellerEmail(database, order),
    subject: `Refund request for order ${reference(order)} was declined`,
    text: `The marketplace declined your request to refund this order. No money has moved, and your payout is unchanged.\n\n${await describe(database, order)}\n\nSee your orders:\n${ordersPage()}\n`,
  }));
}
