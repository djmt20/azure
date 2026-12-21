import type Stripe from 'stripe';
import type { Order, OrderItem, Product } from '../../../shared/types/entities.js';
import { ConflictError } from '../errors/errorTypes.js';
import { getLogger } from '../logger.js';
import type { IDatabaseService } from './database.js';
import { isMissingInStripe } from './payments.js';
import { reverseTransfer } from './payouts.js';

const FINISH_IN_STRIPE = 'Refund it in the Stripe Dashboard instead.';
const REJECTED = 'The buyer’s bank rejected this refund, and Stripe cannot send it to the same card again. The money is back in the marketplace’s Stripe balance, so the marketplace needs to pay the buyer another way.';

/** Everything the buyer paid for one seller's order: products, that seller's shipping, and the tax on both. */
async function amountPaidToSeller(stripe: Stripe, stripeSessionId: string, sellerId: string): Promise<number> {
  let cents = 0;
  for await (const line of stripe.checkout.sessions.listLineItems(stripeSessionId, {
    limit: 100, expand: ['data.price.product'],
  })) {
    const product = line.price?.product;
    if (product && typeof product === 'object' && !product.deleted && product.metadata.marketplace_seller_id === sellerId) {
      cents += line.amount_total;
    }
  }
  return cents;
}

/**
 * Refunds one seller's order in full: takes back the seller's share, then returns the buyer's money.
 * The seller's share comes first so that the platform is never left paying for it.
 * Safe to call again: each step looks for what an earlier attempt already did.
 */
export async function refundOrder(options: {
  database: IDatabaseService;
  stripe: Stripe;
  order: Order;
}): Promise<Order> {
  const { database, stripe, order } = options;
  if (order.paymentStatus === 'refunded') return order;
  if (order.paymentStatus === 'refund_failed') throw new ConflictError(REJECTED);
  if (order.paymentStatus !== 'paid' && order.paymentStatus !== 'refunding') {
    throw new ConflictError('Only paid orders can be refunded');
  }
  const checkout = order.checkoutSessionId
    ? await database.findById<{ id: string; stripeSessionId?: string }>('checkoutSessions', order.checkoutSessionId)
    : null;
  if (!checkout?.stripeSessionId || !order.stripePaymentIntentId) throw new ConflictError('This order has no Stripe payment to refund');

  const session = await stripe.checkout.sessions.retrieve(checkout.stripeSessionId).catch((error: unknown) => {
    if (isMissingInStripe(error, 'checkout.session')) {
      throw new ConflictError('This order was paid through a different Stripe account, such as an earlier test one, so it cannot be refunded here');
    }
    throw error;
  });
  const { latest_charge: charge } = await stripe.paymentIntents.retrieve(order.stripePaymentIntentId, {
    expand: ['latest_charge'],
  });
  if (session.metadata?.charge_pattern !== 'separate' || !charge || typeof charge !== 'object') {
    throw new ConflictError(`This order was paid with an older checkout. ${FINISH_IN_STRIPE}`);
  }

  // Read after the charge, so that a refund made in between is always seen here.
  let refund: Stripe.Refund | undefined;
  let rejected = false;
  let canceled = 0;
  for await (const item of stripe.refunds.list({ charge: charge.id, limit: 100 })) {
    if (item.metadata?.marketplace_order_id !== order.id) continue;
    if (item.status === 'failed') rejected = true;
    else if (item.status === 'canceled') canceled += 1;
    else refund = item;
  }
  const amount = refund?.amount ?? await amountPaidToSeller(stripe, session.id, order.sellerId);
  if (!refund) {
    // Stripe refuses a second refund to a card that rejected the first.
    if (rejected) {
      await database.update<Order>('orders', order.id, { paymentStatus: 'refund_failed' });
      throw new ConflictError(REJECTED);
    }
    // Check everything that would stop the refund before taking money back from the seller.
    if (charge.disputed) throw new ConflictError('The buyer has disputed this payment with their bank. Respond to the dispute in Stripe instead.');
    if (amount <= 0) throw new ConflictError('There is nothing to refund on this order');
    if (charge.amount - charge.amount_refunded < amount) {
      throw new ConflictError(`This payment has already been partly refunded in Stripe. ${FINISH_IN_STRIPE}`);
    }
  }

  // Marked before looking for the transfer: paySellers checks this mark after it makes one, so
  // a payout running at the same time is always reversed by one side or the other.
  if (order.paymentStatus === 'paid') await database.update<Order>('orders', order.id, { paymentStatus: 'refunding' });

  const transfers = await stripe.transfers.list({ transfer_group: checkout.id, limit: 100 });
  const transfer = transfers.data.find((item) => item.metadata.marketplace_seller_id === order.sellerId);
  if (transfer) {
    try {
      await reverseTransfer(stripe, transfer.id);
    } catch (error) {
      // An invalid request moved no money, so the order can go back to how it was. After anything
      // else, such as a lost connection, it stays "refunding" and can be tried again.
      const type = typeof error === 'object' && error !== null && 'type' in error ? error.type : undefined;
      if (type !== 'StripeInvalidRequestError') throw error;
      getLogger('refunds').error({ err: error, orderId: order.id, transferId: transfer.id }, 'Seller share could not be taken back');
      if (!refund) await database.update<Order>('orders', order.id, { paymentStatus: 'paid' });
      throw new ConflictError('The seller’s Stripe balance does not cover this refund yet, so the buyer has not been refunded. Try again once the balance is higher.');
    }
  }

  refund ??= await stripe.refunds.create({
    charge: charge.id,
    amount,
    metadata: { marketplace_order_id: order.id, marketplace_seller_id: order.sellerId },
    // The same key for simultaneous requests, but a new one after a refund is canceled in Stripe.
  }, { idempotencyKey: `order-${order.id}-refund-${canceled}` });

  return recordRefund(database, order.id, refund, transfer !== undefined);
}

async function recordRefund(database: IDatabaseService, orderId: string, refund: Stripe.Refund, reversed: boolean): Promise<Order> {
  try {
    return await database.transaction(async (trx) => {
      // The unique ID lets only one of two simultaneous requests put the items back in stock.
      if (!await trx.findById('stripeEvents', refund.id)) {
        await trx.create('stripeEvents', { id: refund.id, type: 'order_refund' });
      }
      const order = (await trx.findById<Order>('orders', orderId))!;
      const unshipped = order.status === 'pending' || order.status === 'processing';
      if (unshipped) {
        for (const item of await trx.findAll<OrderItem>('orderItems', { filter: { orderId } })) {
          const product = await trx.findById<Product>('products', item.productId);
          if (product) await trx.update<Product>('products', product.id, { inventory: product.inventory + item.quantity });
        }
      }
      return (await trx.update<Order>('orders', orderId, {
        paymentStatus: 'refunded',
        payoutStatus: reversed ? 'reversed' : 'not_required',
        stripeRefundId: refund.id,
        refundedTotal: refund.amount / 100,
        ...(unshipped ? { status: 'cancelled' as const } : {}),
      }))!;
    });
  } catch (error) {
    const current = await database.findById<Order>('orders', orderId);
    if (current?.paymentStatus === 'refunded') return current;
    throw error;
  }
}

/** A bank can reject a refund days later. Mark the order so that it does not look refunded. */
export async function markRefundRejected(database: IDatabaseService, refund: Stripe.Refund): Promise<boolean> {
  const orderId = refund.metadata?.marketplace_order_id;
  const order = orderId ? await database.findById<Order>('orders', orderId) : null;
  if (!order || order.stripeRefundId !== refund.id || order.paymentStatus !== 'refunded') return false;
  await database.update<Order>('orders', order.id, { paymentStatus: 'refund_failed' });
  getLogger('refunds').error({ orderId: order.id, refundId: refund.id, reason: refund.failure_reason }, 'Refund to the buyer failed');
  return true;
}
