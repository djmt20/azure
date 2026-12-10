import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Text } from '@fluentui/react-components';
import { ArrowRightRegular, DeleteRegular } from '@fluentui/react-icons';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/index';
import type { Cart } from '../api/types';

export function CartPage() {
  const [cart, setCart] = useState<Cart | null>(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  useEffect(() => {
    void api.getCart().then(setCart).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : 'Your cart could not be loaded.');
    });
  }, []);
  const subtotal = useMemo(() => cart?.items.reduce((sum, item) => sum + item.product.price * item.quantity, 0) ?? 0, [cart]);
  const shipping = subtotal > 50 || subtotal === 0 ? 0 : 6;
  const tax = subtotal * 0.08;

  if (!cart) return (
    <main className="page-shell narrow-shell">
      <p role={error ? 'alert' : undefined}>{error || 'Loading your cart…'}</p>
      {error && <Button appearance="primary" onClick={() => navigate('/login')}>Sign in to view your cart</Button>}
    </main>
  );
  return (
    <main className="page-shell narrow-shell">
      <div className="section-heading page-title">
        <div><span className="eyebrow">A few good things</span><h1>Your cart</h1></div>
        <Text className="muted">{cart.items.length} {cart.items.length === 1 ? 'piece' : 'pieces'}</Text>
      </div>
      {cart.items.length === 0 ? (
        <Card className="empty-cart">
          <div className="empty-art">✳</div><h2>Your next favorite is out there.</h2>
          <p>Your cart is waiting for something made with care.</p>
          <Button appearance="primary" onClick={() => navigate('/')}>Discover handmade</Button>
        </Card>
      ) : (
        <>
          <div className="cart-layout">
            <section className="cart-items" aria-label="Cart items">
              {cart.items.map(({ product, quantity }) => (
                <article className="cart-item" key={product.id}>
                  <img src={product.image} alt={product.imageAlt} />
                  <div className="cart-item-copy">
                    <span className="eyebrow">{product.seller}</span>
                    <h2><Link to={`/products/${product.slug}`}>{product.name}</Link></h2>
                    <Text className="muted">Quantity {quantity}</Text>
                  </div>
                  <strong>${(product.price * quantity).toFixed(2)}</strong>
                  <Button
                    appearance="subtle"
                    icon={<DeleteRegular />}
                    aria-label={`Remove ${product.name}`}
                    onClick={() => {
                      void api.removeFromCart(product.id).then(setCart).catch((reason: unknown) => {
                        setError(reason instanceof Error ? reason.message : 'The item could not be removed.');
                      });
                    }}
                  />
                </article>
              ))}
            </section>
            <Card className="order-summary">
              <span className="eyebrow">Order summary</span>
              <div><span>Subtotal</span><strong>${subtotal.toFixed(2)}</strong></div>
              <div><span>Shipping</span><strong>{shipping === 0 ? 'Free' : `$${shipping.toFixed(2)}`}</strong></div>
              <div><span>Estimated tax</span><strong>${tax.toFixed(2)}</strong></div>
              <div className="summary-total"><strong>Order total</strong><strong>${(subtotal + shipping + tax).toFixed(2)}</strong></div>
              <Button appearance="primary" icon={<ArrowRightRegular />} iconPosition="after" onClick={() => navigate('/checkout')}>Continue to checkout</Button>
              <p>Shipping is free on orders over $50.</p>
            </Card>
          </div>
          <Link to="/" className="back-link">← Continue shopping</Link>
        </>
      )}
    </main>
  );
}
