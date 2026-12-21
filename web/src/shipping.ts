import type { Cart } from './api/types';

export interface SellerShipping {
  sellerId: string;
  seller: string;
  cost: number;
}

// Shown before payment only. The API sets the real charge: keep in step with SHIPPING_RULE in
// api/src/services/payouts.ts.
export const PER_SELLER = 6;
export const FREE_OVER = 50;

/** Each seller sends their own parcel: $6, or free when the items from that seller are over $50. */
export function shippingBySeller(items: Cart['items']): SellerShipping[] {
  const sellers = new Map<string, { seller: string; goods: number }>();
  for (const { product, quantity } of items) {
    const goods = sellers.get(product.sellerId)?.goods ?? 0;
    sellers.set(product.sellerId, { seller: product.seller, goods: goods + product.price * quantity });
  }
  return [...sellers].map(([sellerId, { seller, goods }]) => ({ sellerId, seller, cost: goods > FREE_OVER ? 0 : PER_SELLER }));
}

export function shippingTotal(shipping: SellerShipping[]): number {
  return shipping.reduce((sum, { cost }) => sum + cost, 0);
}
