import type Stripe from 'stripe';
import type { Order, Seller } from '../../../shared/types/entities.js';
import { getLogger } from '../logger.js';
import type { IDatabaseService } from './database.js';

export interface PayoutLine {
  sellerId: string;
  unitPrice: number;
  quantity: number;
  /** The seller's rate when the buyer checked out. Lines from before rates were per seller have none. */
  feeRate?: number | null;
}

export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export interface ShippingRule {
  perSellerCents: number;
  freeOverCents: number;
}

/** Each seller sends their own parcel. The web app shows the same rule from web/src/shipping.ts. */
export const SHIPPING_RULE: ShippingRule = { perSellerCents: 600, freeOverCents: 5000 };

function goodsBySeller(lines: PayoutLine[]): Map<string, number> {
  const goods = new Map<string, number>();
  for (const line of lines) {
    goods.set(line.sellerId, (goods.get(line.sellerId) ?? 0) + toCents(line.unitPrice) * line.quantity);
  }
  return goods;
}

/** What each seller charges to ship: free once the items from that seller pass the threshold. */
export function shippingBySeller(lines: PayoutLine[], rule: ShippingRule): Map<string, number> {
  return new Map([...goodsBySeller(lines)].map(
    ([sellerId, goods]) => [sellerId, goods > rule.freeOverCents ? 0 : rule.perSellerCents],
  ));
}

/**
 * Each seller's share of one buyer payment, in the cents the buyer was charged in: their products,
 * minus the platform fee, plus their own shipping. Tax is never included; the platform collects
 * and remits it. Each seller's fee is the rate saved with their lines, or else `defaultRate`.
 */
export function splitSellerPayouts(lines: PayoutLine[], rule: ShippingRule, defaultRate: number): Map<string, number> {
  const shipping = shippingBySeller(lines, rule);
  const rate = (sellerId: string) => {
    const saved = lines.find((line) => line.sellerId === sellerId && line.feeRate != null)?.feeRate;
    return saved == null ? defaultRate : Number(saved);
  };
  return new Map([...goodsBySeller(lines)].map(
    ([sellerId, goods]) => [sellerId, goods - Math.round(goods * rate(sellerId)) + shipping.get(sellerId)!],
  ));
}

/** The split fixed when the buyer checked out, which Stripe keeps with the payment. */
export function agreedPayouts(lines: PayoutLine[], metadata: Stripe.Metadata): Map<string, number> {
  return splitSellerPayouts(
    lines,
    { perSellerCents: Number(metadata.shipping_per_seller_cents), freeOverCents: Number(metadata.shipping_free_over_cents) },
    Number(metadata.platform_fee_rate),
  );
}

/** Carries the reason each order is still unpaid, by order ID. */
export class PayoutError extends Error {
  constructor(message: string, readonly reasons: Map<string, string>) {
    super(message);
    this.name = 'PayoutError';
  }
}

/** Takes back whatever is left of a transfer. Does nothing if it has already been reversed. */
export async function reverseTransfer(stripe: Stripe, transferId: string): Promise<void> {
  const isReversed = async () => (await stripe.transfers.retrieve(transferId)).reversed;
  if (await isReversed()) return;
  try {
    // No amount means all of it, so two simultaneous calls cannot take back too much.
    await stripe.transfers.createReversal(transferId);
  } catch (error) {
    if (!await isReversed()) throw error;
  }
}

/**
 * Pays every seller whose order from this checkout is still unpaid, out of the buyer's charge.
 * Safe to call again after a partial failure: sellers who were already paid are skipped.
 * Throws if anyone is still unpaid, so that Stripe redelivers the webhook.
 */
export async function paySellers(options: {
  database: IDatabaseService;
  stripe: Stripe;
  checkoutSessionId: string;
  paymentIntentId: string;
  payouts: Map<string, number>;
}): Promise<void> {
  const { database, stripe, checkoutSessionId, paymentIntentId, payouts } = options;
  const orders = await database.findAll<Order>('orders', { filter: { checkoutSessionId } });
  const unpaid = orders.filter((order) => order.payoutStatus === 'pending' && order.paymentStatus === 'paid');
  if (unpaid.length === 0) return;

  const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId, {
    expand: ['latest_charge.balance_transaction'],
  });
  const charge = paymentIntent.latest_charge;
  if (charge && typeof charge === 'object') {
    if (charge.refunded) {
      // Refunded in the Stripe Dashboard, so there is nothing left to share.
      for (const order of unpaid) await database.update<Order>('orders', order.id, { payoutStatus: 'not_required' });
      getLogger('payouts').warn({ checkoutSessionId }, 'Payment was refunded in Stripe; sellers will not be paid');
      return;
    }
    if (charge.disputed) throw new Error('The buyer has disputed this payment with their bank, so the payout is on hold');
  }
  const settled = typeof charge === 'object' ? charge?.balance_transaction : undefined;
  if (!charge || typeof charge !== 'object' || !settled || typeof settled !== 'object') {
    throw new Error(`Charge for checkout ${checkoutSessionId} has not settled yet; seller payouts will be retried`);
  }

  // Idempotency keys expire, so also look for transfers made by an earlier attempt.
  const existing = await stripe.transfers.list({ transfer_group: checkoutSessionId, limit: 100 });
  const failed = new Map<string, string>();
  for (const order of unpaid) {
    try {
      const amount = payouts.get(order.sellerId) ?? 0;
      if (amount <= 0) {
        await database.update<Order>('orders', order.id, { payoutStatus: 'not_required' });
        continue;
      }
      let transfer = existing.data.find((item) => item.metadata.marketplace_seller_id === order.sellerId);
      if (!transfer) {
        const seller = await database.findById<Seller>('sellers', order.sellerId);
        if (!seller?.stripeAccountId) throw new Error('Seller has no Stripe account');
        transfer = await stripe.transfers.create({
          // Stripe requires the currency the charge settled in, which can differ from the buyer's.
          // Rounding down keeps the total within the charge.
          amount: Math.floor(amount * (settled.exchange_rate ?? 1)),
          currency: settled.currency,
          destination: seller.stripeAccountId,
          source_transaction: charge.id,
          transfer_group: checkoutSessionId,
          metadata: {
            marketplace_checkout_session_id: checkoutSessionId,
            marketplace_order_id: order.id,
            marketplace_seller_id: order.sellerId,
          },
        }, { idempotencyKey: `checkout-${checkoutSessionId}-seller-${order.sellerId}` });
      }
      await database.update<Order>('orders', order.id, { payoutStatus: 'transferred', stripeTransferId: transfer.id });
      const current = await database.findById<Order>('orders', order.id);
      if (current && current.paymentStatus !== 'paid') {
        // The order was refunded while this payout was being made.
        await reverseTransfer(stripe, transfer.id);
        await database.update<Order>('orders', order.id, { payoutStatus: 'reversed' });
      }
    } catch (error) {
      // One seller's problem must not stop the others from being paid.
      failed.set(order.id, error instanceof Error ? error.message : String(error));
      getLogger('payouts').error({ err: error, checkoutSessionId, orderId: order.id, sellerId: order.sellerId }, 'Seller payout failed');
    }
  }
  if (failed.size > 0) {
    throw new PayoutError(`${failed.size} seller payout(s) failed for checkout ${checkoutSessionId}; they will be retried`, failed);
  }
}
