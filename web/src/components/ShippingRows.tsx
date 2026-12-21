import type { SellerShipping } from '../shipping';

/** One shipping line per seller, for the cart and checkout totals. */
export function ShippingRows({ shipping }: { shipping: SellerShipping[] }) {
  return shipping.map(({ sellerId, seller, cost }) => (
    <div key={sellerId} className="shipping-row">
      <span>Shipping{shipping.length > 1 && <small className="muted">from {seller}</small>}</span>
      <strong>{cost === 0 ? 'Free' : `$${cost.toFixed(2)}`}</strong>
    </div>
  ));
}
