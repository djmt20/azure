import type { Cart, Currency } from './api/types';

export interface SellerShipping {
  sellerId: string;
  seller: string;
  /** The seller's, which their shipping is charged in. */
  currency: Currency;
  cost: number;
}

// Shown before payment only. The API sets the real charge: keep in step with SHIPPING_RULE in
// api/src/services/payouts.ts.
export const PER_SELLER = 6;
export const FREE_OVER = 50;

/** Each seller sends their own parcel: 6, or free when the items from that seller are over 50, in the seller's currency. */
export function shippingBySeller(items: Cart['items']): SellerShipping[] {
  const sellers = new Map<string, { seller: string; currency: Currency; goods: number }>();
  for (const { product, quantity } of items) {
    const goods = sellers.get(product.sellerId)?.goods ?? 0;
    sellers.set(product.sellerId, { seller: product.seller, currency: product.currency, goods: goods + product.price * quantity });
  }
  return [...sellers].map(([sellerId, { seller, currency, goods }]) => ({ sellerId, seller, currency, cost: goods > FREE_OVER ? 0 : PER_SELLER }));
}

export function shippingTotal(shipping: SellerShipping[]): number {
  return shipping.reduce((sum, { cost }) => sum + cost, 0);
}

/** A cart's items in one currency, with their totals. Each is paid for in its own payment. */
export interface CurrencyGroup {
  currency: Currency;
  items: Cart['items'];
  subtotal: number;
  shipping: SellerShipping[];
  /** Before tax, which Stripe works out at payment. */
  total: number;
}

/** The cart split by currency, in the order its items were added. */
export function byCurrency(items: Cart['items']): CurrencyGroup[] {
  const groups = new Map<Currency, Cart['items']>();
  for (const item of items) groups.set(item.product.currency, [...(groups.get(item.product.currency) ?? []), item]);
  return [...groups].map(([currency, group]) => {
    const subtotal = group.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
    const shipping = shippingBySeller(group);
    return { currency, items: group, subtotal, shipping, total: subtotal + shippingTotal(shipping) };
  });
}
