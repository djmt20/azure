import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button, Card, Text } from '@fluentui/react-components';
import { ArrowRightRegular, DeleteRegular } from '@fluentui/react-icons';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/index';
import type { Cart, ShippingAddress } from '../api/types';
import { ShippingRows } from '../components/ShippingRows';
import { useI18n } from '../i18n';
import { PageLoading } from '../components/PageLoading';
import { shippingBySeller, shippingTotal } from '../shipping';
import { lineName, productPath } from '../variants';
import { deliveryCountries, regionOptions, type DeliveryCountry } from '../regions';

export function CheckoutPage() {
  const { language, t, money, errorText } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const success = location.pathname.endsWith('/success');
  const [cart, setCart] = useState<Cart | null>(null);
  const [shipping, setShipping] = useState<ShippingAddress>({
    name: api.getCurrentUser()?.name ?? '',
    line1: '',
    line2: '',
    city: '',
    region: '',
    postalCode: '',
    country: 'CA',
  });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (success) {
      setLoading(false);
      return;
    }
    void api.getCart()
      .then(setCart)
      .catch((reason: unknown) => setError(errorText(reason, t.cart.loadFailed)))
      .finally(() => setLoading(false));
  }, [success]);

  const subtotal = useMemo(() => cart?.items.reduce((sum, item) => sum + item.lineTotal, 0) ?? 0, [cart]);
  const sellerShipping = shippingBySeller(cart?.items ?? []);
  const country = shipping.country as DeliveryCountry;
  const totalBeforeTax = subtotal + shippingTotal(sellerShipping);

  const removeItem = async (productId: string, variantId?: string) => {
    setRemovingId(`${productId}:${variantId ?? ''}`);
    setError('');
    try {
      setCart(await api.removeFromCart(productId, variantId));
    } catch (reason) {
      setError(errorText(reason, t.cart.removeFailed));
    } finally {
      setRemovingId(null);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!cart) return;
    setSubmitting(true);
    setError('');
    try {
      const result = await api.checkout({ cartId: cart.id, shippingAddress: shipping });
      window.location.assign(result.url);
    } catch (reason) {
      setError(errorText(reason, t.checkout.failed));
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return <main className="page-shell narrow-shell checkout-success"><span className="eyebrow">{t.checkout.doneEyebrow}</span><h1>{t.checkout.doneTitle}</h1><p>{t.checkout.doneText}</p><div className="checkout-success-actions"><Button appearance="primary" onClick={() => navigate('/orders')}>{t.checkout.viewPurchases}</Button><Link className="text-link" to="/">{t.checkout.keepShopping}</Link></div></main>;
  }

  if (loading) return <main className="page-shell narrow-shell"><PageLoading label={t.checkout.loading} /></main>;
  if (!cart && error) return <main className="page-shell narrow-shell"><p role="alert">{error}</p><Link className="text-link" to="/">{t.checkout.emptyLink}</Link></main>;
  if (!cart || cart.items.length === 0) return <main className="page-shell narrow-shell"><h1>{t.checkout.empty}</h1><Link className="text-link" to="/">{t.checkout.emptyLink}</Link></main>;

  return (
    <main className="page-shell narrow-shell checkout-page">
      <Link to="/cart" className="back-link">{t.checkout.back}</Link>
      <div className="section-heading page-title"><div><span className="eyebrow">{t.checkout.eyebrow}</span><h1>{t.checkout.title}</h1></div></div>
      {new URLSearchParams(location.search).get('checkout') === 'cancelled' && <p role="status" className="seller-success">{t.checkout.cancelled}</p>}
      {error && <div role="alert" className="form-error">{error}</div>}
      <div className="checkout-layout">
        <form className="checkout-form" onSubmit={submit}>
          <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}><section className="checkout-section"><div className="checkout-section-title"><span>1</span><div><h2>{t.checkout.delivery}</h2><Text className="muted">{t.checkout.deliveryHint}</Text></div></div>
            <div className="checkout-form-grid">
              <label className="checkout-form-wide">{t.checkout.fullName}<input required maxLength={100} autoComplete="name" value={shipping.name} onChange={(event) => setShipping({ ...shipping, name: event.target.value })} /></label>
              <label className="checkout-form-wide">{t.checkout.address}<input required maxLength={200} autoComplete="shipping address-line1" value={shipping.line1} onChange={(event) => setShipping({ ...shipping, line1: event.target.value })} /></label>
              <label className="checkout-form-wide">{t.checkout.apartment} <span className="muted">{t.checkout.optional}</span><input maxLength={200} autoComplete="shipping address-line2" value={shipping.line2} onChange={(event) => setShipping({ ...shipping, line2: event.target.value })} /></label>
              <label className="checkout-form-wide">{t.checkout.country}<select required autoComplete="shipping country" value={shipping.country} onChange={(event) => setShipping({ ...shipping, country: event.target.value, region: '' })}>
                {Object.entries(deliveryCountries).map(([code, { name }]) => <option key={code} value={code}>{name[language]}</option>)}
              </select></label>
              <label>{t.checkout.city}<input required maxLength={100} autoComplete="shipping address-level2" value={shipping.city} onChange={(event) => setShipping({ ...shipping, city: event.target.value })} /></label>
              <label>{t.checkout.regionLabel[country]}<select required autoComplete="shipping address-level1" value={shipping.region} onChange={(event) => setShipping({ ...shipping, region: event.target.value })}>
                <option value="" disabled>{t.checkout.choose}</option>
                {regionOptions(country, language).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </select></label>
              <label className="checkout-form-wide">{t.checkout.postalLabel[country]}<input required maxLength={20} autoComplete="shipping postal-code" value={shipping.postalCode} onChange={(event) => setShipping({ ...shipping, postalCode: event.target.value })} /></label>
            </div>
          </section></fieldset>
          <Button type="submit" appearance="primary" size="large" icon={<ArrowRightRegular />} iconPosition="after" disabled={submitting || removingId !== null}>{submitting ? t.checkout.opening : t.checkout.pay}</Button>
        </form>
        <Card className="checkout-summary"><span className="eyebrow">{t.checkout.yourOrder}</span>{cart.items.map((item) => <div className="checkout-summary-item" key={`${item.product.id}:${item.variantId ?? ''}`}><Link className="checkout-summary-image" to={productPath(item.product.slug, item.variantId, item.quantity)} aria-label={t.discover.view(item.product.name)}><img src={item.product.image} alt="" /></Link><div><strong>{item.product.name}</strong>{item.variantLabel && <small>{item.variantLabel}</small>}<small>{item.quantity} × {money(item.product.price)}</small></div><span>{money(item.lineTotal)}</span><Button appearance="subtle" icon={<DeleteRegular />} aria-label={t.removeItem(lineName(item.product.name, item.variantLabel))} title={t.remove} disabled={submitting || removingId !== null} onClick={() => void removeItem(item.product.id, item.variantId)} /></div>)}<div className="checkout-totals"><div><span>{t.subtotal}</span><strong>{money(subtotal)}</strong></div><ShippingRows shipping={sellerShipping} /><div><span>{t.tax}</span><span className="muted">{t.taxLater}</span></div><div className="summary-total"><span>{t.totalBeforeTax}</span><strong>{money(totalBeforeTax)}</strong></div></div></Card>
      </div>
    </main>
  );
}
