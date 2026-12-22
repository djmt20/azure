import type Stripe from 'stripe';
import type { Currency } from '../../../shared/currency.js';
import type { Order, ShippingAddress, User } from '../../../shared/types/entities.js';
import type { IDatabaseService } from './database.js';
import { sellerDetails } from './marketplace.js';
import { notify } from './notify.js';
import { getPublicAppUrl } from './payments.js';

export interface PaidLine {
  sellerId: string;
  productName: string;
  variantLabel?: string | null;
  unitPrice: number;
  quantity: number;
}

const toAmount = (cents: number | null | undefined) => (typeof cents === 'number' ? cents / 100 : undefined);
const roundCents = (amount: number) => Math.round(amount * 100) / 100;

/**
 * Emails the buyer once their payment has gone through and the orders are saved: what they bought from
 * each maker, what Stripe charged, and where it is going. A problem is logged, never passed on.
 */
export async function confirmOrders(database: IDatabaseService, details: {
  userId: string;
  checkoutSessionId: string;
  orders: Order[];
  lines: PaidLine[];
  currency: Currency;
  address: ShippingAddress;
  stripeSession: Pick<Stripe.Checkout.Session, 'amount_subtotal' | 'amount_total' | 'total_details'>;
}): Promise<void> {
  const { userId, checkoutSessionId, orders, lines, currency, address, stripeSession } = details;
  await notify('orderConfirmed', { checkoutSessionId }, async () => {
    const buyer = await database.findById<User>('users', userId);
    const seller = sellerDetails(database);
    const subtotal = roundCents(lines.reduce((sum, line) => sum + Number(line.unitPrice) * line.quantity, 0));
    // Tax is added on top of the prices, so Stripe's subtotal is the items and their shipping.
    const beforeTax = toAmount(stripeSession.amount_subtotal);
    const total = toAmount(stripeSession.amount_total);
    const confirmation = {
      orders: await Promise.all(orders.map(async (order) => ({
        id: order.id,
        seller: (await seller(order.sellerId)).sellerName,
        lines: lines.filter((line) => line.sellerId === order.sellerId),
      }))),
      currency,
      subtotal,
      shipping: beforeTax === undefined ? undefined : Math.max(0, roundCents(beforeTax - subtotal)),
      tax: toAmount(stripeSession.total_details?.amount_tax) ?? (total === undefined ? undefined : 0),
      total,
      address,
      link: `${getPublicAppUrl()}/orders`,
    };
    return {
      to: buyer ? [{ email: buyer.email, language: buyer.language }] : [],
      compose: (wording) => wording.orderConfirmed(confirmation),
    };
  });
}
