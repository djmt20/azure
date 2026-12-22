import type Stripe from 'stripe';
import type { Order, Seller } from '../../../shared/types/entities.js';
import { getLogger } from '../logger.js';
import type { IDatabaseService } from './database.js';
import { admins, notify } from './notify.js';
import { getPublicAppUrl, isMissingInStripe } from './payments.js';
import { agreedPayouts, PayoutError, paySellers, type PayoutLine } from './payouts.js';

/** Leaves time for the payment webhook, and Stripe's first retries, to pay the seller. */
const GRACE_MS = 60 * 60 * 1000;

interface StuckPayout {
  order: Order;
  owedCents?: number;
  reason: string;
}

const isUnpaid = (order: Order) => order.payoutStatus === 'pending' && order.paymentStatus === 'paid';

/** Tries again to pay every seller who is still owed money, and returns those it could not pay. */
async function retryPayouts(database: IDatabaseService, stripe: Stripe): Promise<StuckPayout[]> {
  const pending = await database.findAll<Order>('orders', {
    filter: { payoutStatus: 'pending', paymentStatus: 'paid' }, orderBy: 'createdAt',
  });
  const checkouts = new Map<string, Order[]>();
  for (const order of pending) {
    if (!order.checkoutSessionId || !order.stripePaymentIntentId) continue;
    if (Date.now() - new Date(order.createdAt).getTime() < GRACE_MS) continue;
    checkouts.set(order.checkoutSessionId, [...checkouts.get(order.checkoutSessionId) ?? [], order]);
  }

  const stuck: StuckPayout[] = [];
  for (const [checkoutSessionId, orders] of checkouts) {
    let payouts: Map<string, number> | undefined;
    try {
      const checkout = await database.findById<{ id: string; stripeSessionId?: string }>('checkoutSessions', checkoutSessionId);
      if (!checkout?.stripeSessionId) throw new Error('The checkout has no Stripe session');
      const session = await stripe.checkout.sessions.retrieve(checkout.stripeSessionId);
      if (session.metadata?.charge_pattern !== 'separate') {
        throw new Error('Paid through an older checkout, so it has to be paid out from Stripe by hand');
      }
      const lines = await database.findAll<PayoutLine>('checkoutSessionItems', { filter: { checkoutSessionId } });
      payouts = agreedPayouts(lines, session.metadata);
      await paySellers({ database, stripe, checkoutSessionId, paymentIntentId: orders[0].stripePaymentIntentId!, payouts });
    } catch (error) {
      if (isMissingInStripe(error, 'checkout.session')) {
        // Left over from another Stripe account, such as an earlier sandbox. Nobody can act on these.
        getLogger('payouts').warn({ checkoutSessionId }, 'Unpaid order is not in this Stripe account; ignored');
        continue;
      }
      for (const { id } of orders) {
        const order = await database.findById<Order>('orders', id);
        if (!order || !isUnpaid(order)) continue;
        const reason = (error instanceof PayoutError && error.reasons.get(id)) || (error instanceof Error ? error.message : String(error));
        stuck.push({ order, owedCents: payouts?.get(order.sellerId), reason: reason.replace(/\s+/g, ' ').slice(0, 300) });
      }
    }
  }
  return stuck;
}

/** Retries unpaid sellers, then emails the admins about anyone still unpaid. Repeats daily until they are paid. */
export async function checkStuckPayouts(database: IDatabaseService, stripe: Stripe): Promise<number> {
  const stuck = await retryPayouts(database, stripe);
  if (stuck.length === 0) return 0;
  const orderIds = stuck.map(({ order }) => order.id);
  getLogger('payouts').error({ orderIds }, 'Sellers are still unpaid after a retry');
  await notify('stuck-payouts', { orderIds }, async () => {
    const payouts = await Promise.all(stuck.map(async ({ order, owedCents, reason }) => ({
      orderId: order.id,
      placed: new Date(order.createdAt).toISOString().slice(0, 10),
      seller: (await database.findById<Seller>('sellers', order.sellerId))?.displayName ?? order.sellerId,
      owed: owedCents === undefined ? undefined : owedCents / 100,
      currency: order.currency,
      reason,
    })));
    const link = `${getPublicAppUrl()}/seller/dashboard?view=orders`;
    return { to: await admins(database), compose: (wording) => wording.stuckPayouts(payouts, link) };
  });
  return stuck.length;
}
