import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button, Card, Text } from '@fluentui/react-components';
import { ArrowRightRegular, LockClosedRegular } from '@fluentui/react-icons';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/index';
import type { Cart, ShippingAddress } from '../api/types';

// Stripe.js is loaded from https://js.stripe.com/dahlia/stripe.js in index.html (never bundled).
type StripeFactory = (publishableKey: string) => {
  initCheckoutFormSdk(options: { clientSecret: string | Promise<string>; appearance: unknown }): any;
};
declare global {
  interface Window { Stripe?: StripeFactory }
}

const stripeAppearance = {
  theme: 'stripe',
  labels: 'auto',
  inputs: 'spaced',
  variables: {
    borderRadius: '4px',
    colorBackground: '#ffffff',
    colorDanger: '#df1b41',
    colorPrimary: '#0570de',
    colorSuccess: '#00c853',
    colorText: '#30313d',
    fontFamily: 'default',
    fontSizeBase: '16px',
    spacingUnit: '4px',
  },
};

export function CheckoutPage() {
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
    country: 'US',
  });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [clientSecret, setClientSecret] = useState('');

  useEffect(() => {
    if (success) {
      setLoading(false);
      return;
    }
    void api.getCart()
      .then(setCart)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Your cart could not be loaded.'))
      .finally(() => setLoading(false));
  }, [success]);

  useEffect(() => {
    if (!clientSecret) return;
    const publishableKey = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string | undefined;
    if (!window.Stripe || !publishableKey) {
      setError('Payments are not configured yet.');
      return;
    }
    let cancelled = false;
    const stripe = window.Stripe(publishableKey);
    const checkout = stripe.initCheckoutFormSdk({ clientSecret, appearance: stripeAppearance });
    const form = checkout.createForm({ layout: 'expanded' });
    form.mount('#checkout-form');

    void checkout.loadActions().then((loadActionsResult: any) => {
      if (cancelled || loadActionsResult.type !== 'success') return;
      form.on('confirm', async (event: unknown) => {
        try {
          const result = await loadActionsResult.actions.confirm({ formConfirmEvent: event });
          if (result?.type === 'error') setError(result.error?.message ?? 'Payment could not be confirmed.');
        } catch (reason) {
          console.error('Payment confirmation error:', reason);
          setError('Payment could not be confirmed.');
        }
      });
    });

    return () => {
      cancelled = true;
      form.unmount?.();
    };
  }, [clientSecret]);

  const subtotal = useMemo(() => cart?.items.reduce((sum, item) => sum + item.lineTotal, 0) ?? 0, [cart]);
  const shippingCost = subtotal > 50 || subtotal === 0 ? 0 : 6;
  const estimatedTax = subtotal * 0.08;
  const total = subtotal + shippingCost + estimatedTax;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!cart) return;
    setSubmitting(true);
    setError('');
    try {
      const result = await api.checkout({ cartId: cart.id, shippingAddress: shipping });
      setClientSecret(result.client_secret);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Checkout could not be started.');
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return <main className="page-shell narrow-shell checkout-success"><span className="eyebrow">Payment received</span><h1>Your order is processing.</h1><p>Stripe confirmed the checkout return. Your order will appear shortly after payment fulfillment completes.</p><div className="checkout-success-actions"><Button appearance="primary" onClick={() => navigate('/orders')}>View orders</Button><Link className="text-link" to="/">Continue shopping</Link></div></main>;
  }

  if (loading) return <main className="page-shell narrow-shell"><p>Preparing your checkout…</p></main>;
  if (!cart || cart.items.length === 0) return <main className="page-shell narrow-shell"><h1>Your cart is empty.</h1><Link className="text-link" to="/">Return to the marketplace</Link></main>;

  return (
    <main className="page-shell narrow-shell checkout-page">
      <Link to="/cart" className="back-link">← Back to cart</Link>
      <div className="section-heading page-title"><div><span className="eyebrow">Secure checkout</span><h1>Where should we send your order?</h1></div></div>
      {new URLSearchParams(location.search).get('checkout') === 'cancelled' && <p role="status" className="seller-success">Checkout was cancelled. Your cart is still here.</p>}
      {error && <div role="alert" className="form-error">{error}</div>}
      <div className="checkout-layout">
        <form className="checkout-form" onSubmit={submit}>
          <fieldset disabled={Boolean(clientSecret)} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}><section className="checkout-section"><div className="checkout-section-title"><span>1</span><div><h2>Delivery details</h2><Text className="muted">Used for shipping and order fulfillment.</Text></div></div>
            <div className="checkout-form-grid">
              <label className="checkout-form-wide">Full name<input required maxLength={100} autoComplete="name" value={shipping.name} onChange={(event) => setShipping({ ...shipping, name: event.target.value })} /></label>
              <label className="checkout-form-wide">Address<input required maxLength={200} autoComplete="shipping address-line1" value={shipping.line1} onChange={(event) => setShipping({ ...shipping, line1: event.target.value })} /></label>
              <label className="checkout-form-wide">Apartment, suite, etc. <span className="muted">(optional)</span><input maxLength={200} autoComplete="shipping address-line2" value={shipping.line2} onChange={(event) => setShipping({ ...shipping, line2: event.target.value })} /></label>
              <label>City<input required maxLength={100} autoComplete="shipping address-level2" value={shipping.city} onChange={(event) => setShipping({ ...shipping, city: event.target.value })} /></label>
              <label>State / region<input required maxLength={100} autoComplete="shipping address-level1" value={shipping.region} onChange={(event) => setShipping({ ...shipping, region: event.target.value })} /></label>
              <label>Postal code<input required maxLength={20} autoComplete="shipping postal-code" value={shipping.postalCode} onChange={(event) => setShipping({ ...shipping, postalCode: event.target.value })} /></label>
              <label>Country<input required maxLength={2} minLength={2} autoComplete="shipping country" value={shipping.country} onChange={(event) => setShipping({ ...shipping, country: event.target.value.toUpperCase() })} /></label>
            </div>
          </section></fieldset>
          <section className="checkout-section"><div className="checkout-section-title"><span>2</span><div><h2>Payment</h2><Text className="muted">Complete payment securely with Stripe.</Text></div></div><div className="checkout-payment-note"><LockClosedRegular /><span>Your payment details never touch Hearth &amp; Hand servers.</span></div>{clientSecret && <div id="checkout-form" />}</section>
          {!clientSecret && <Button type="submit" appearance="primary" size="large" icon={<ArrowRightRegular />} iconPosition="after" disabled={submitting}>{submitting ? 'Opening secure checkout…' : `Continue to secure payment · $${total.toFixed(2)}`}</Button>}
        </form>
        <Card className="checkout-summary"><span className="eyebrow">Your order</span>{cart.items.map((item) => <div className="checkout-summary-item" key={item.product.id}><img src={item.product.image} alt="" /><div><strong>{item.product.name}</strong><small>{item.quantity} × ${item.product.price.toFixed(2)}</small></div><span>${item.lineTotal.toFixed(2)}</span></div>)}<div className="checkout-totals"><div><span>Subtotal</span><strong>${subtotal.toFixed(2)}</strong></div><div><span>Shipping</span><strong>{shippingCost === 0 ? 'Free' : `$${shippingCost.toFixed(2)}`}</strong></div><div><span>Estimated tax</span><strong>${estimatedTax.toFixed(2)}</strong></div><div className="summary-total"><span>Total</span><strong>${total.toFixed(2)}</strong></div></div></Card>
      </div>
    </main>
  );
}
