import { useI18n } from '../i18n';
import type { SellerShipping } from '../shipping';

/** One shipping line per seller, for the cart and checkout totals. */
export function ShippingRows({ shipping }: { shipping: SellerShipping[] }) {
  const { t, money } = useI18n();
  return shipping.map(({ sellerId, seller, cost, currency }) => (
    <div key={sellerId} className="shipping-row">
      <span>{t.shipping}{shipping.length > 1 && <small className="muted">{t.shippingFrom(seller)}</small>}</span>
      <strong>{cost === 0 ? t.free : money(cost, currency)}</strong>
    </div>
  ));
}
