import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Text } from '@fluentui/react-components';
import { AddRegular, ArrowRightRegular, DeleteRegular, SubtractRegular } from '@fluentui/react-icons';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/index';
import type { Cart } from '../api/types';
import { ShippingRows } from '../components/ShippingRows';
import { useI18n } from '../i18n';
import { PageLoading } from '../components/PageLoading';
import { FREE_OVER, PER_SELLER, shippingBySeller, shippingTotal } from '../shipping';
import { lineName, productPath } from '../variants';


const lineKey = (productId: string, variantId?: string) => `${productId}:${variantId ?? ''}`;

export function CartPage() {
  const { t, money, wholeMoney, errorText } = useI18n();
  const [cart, setCart] = useState<Cart | null>(null);
  const [error, setError] = useState('');
  const [updatingProductId, setUpdatingProductId] = useState<string | null>(null);
  const navigate = useNavigate();
  useEffect(() => {
    void api.getCart().then(setCart).catch((reason: unknown) => {
      setError(errorText(reason, t.cart.loadFailed));
    });
  }, []);
  const subtotal = useMemo(() => cart?.items.reduce((sum, item) => sum + item.product.price * item.quantity, 0) ?? 0, [cart]);
  const pieces = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const shipping = shippingBySeller(cart?.items ?? []);

  const updateQuantity = async (productId: string, variantId: string | undefined, quantity: number) => {
    setUpdatingProductId(lineKey(productId, variantId));
    setError('');
    try {
      setCart(await api.updateCartItemQuantity(productId, variantId, quantity));
    } catch (reason) {
      setError(errorText(reason, t.cart.quantityFailed));
    } finally {
      setUpdatingProductId(null);
    }
  };

  if (!cart) return (
    <main className="page-shell narrow-shell">
      {error ? <p role="alert">{error}</p> : <PageLoading label={t.cart.loading} />}
      {error && <Button appearance="primary" onClick={() => navigate('/login')}>{t.cart.signIn}</Button>}
    </main>
  );
  return (
    <main className="page-shell narrow-shell">
      <div className="section-heading page-title">
        <div><span className="eyebrow">{t.cart.eyebrow}</span><h1>{t.cart.title}</h1></div>
        <Text className="muted">{t.cart.count(pieces)}</Text>
      </div>
      {error && <p className="cart-error" role="alert">{error}</p>}
      {cart.items.length === 0 ? (
        <Card className="empty-cart">
          <div className="empty-art">✳</div><h2>{t.cart.emptyTitle}</h2>
          <p>{t.cart.emptyText}</p>
          <Button appearance="primary" onClick={() => navigate('/')}>{t.cart.emptyButton}</Button>
        </Card>
      ) : (
        <>
          <div className="cart-layout">
            <section className="cart-items" aria-label={t.cart.items}>
              {cart.items.map(({ product, quantity, variantId, variantLabel }) => (
                <article className="cart-item" key={lineKey(product.id, variantId)}>
                  <Link className="cart-item-image" to={productPath(product.slug, variantId, quantity)} aria-label={t.discover.view(product.name)}><img src={product.image} alt="" /></Link>
                  <div className="cart-item-copy">
                    <span className="eyebrow">{product.seller}</span>
                    <h2><Link to={productPath(product.slug, variantId, quantity)}>{product.name}</Link></h2>
                    {variantLabel && <Text className="cart-variant">{variantLabel}</Text>}
                    <div className="cart-quantity" aria-label={t.cart.quantityFor(lineName(product.name, variantLabel))}>
                      <Button
                        appearance="subtle"
                        icon={<SubtractRegular />}
                        aria-label={t.cart.decrease(lineName(product.name, variantLabel))}
                        disabled={updatingProductId !== null || quantity <= 1}
                        onClick={() => void updateQuantity(product.id, variantId, quantity - 1)}
                      />
                      <Text aria-live="polite">{quantity}</Text>
                      <Button
                        appearance="subtle"
                        icon={<AddRegular />}
                        aria-label={t.cart.increase(lineName(product.name, variantLabel))}
                        disabled={updatingProductId !== null || quantity >= Math.min(product.inventory, 99)}
                        onClick={() => void updateQuantity(product.id, variantId, quantity + 1)}
                      />
                    </div>
                    <Text className="cart-stock">
                      {product.inventory > 0
                        ? t.cart.available(product.inventory)
                        : t.outOfStock}
                    </Text>
                  </div>
                  <strong>{money(product.price * quantity)}</strong>
                  <Button
                    appearance="subtle"
                    icon={<DeleteRegular />}
                    aria-label={t.removeItem(lineName(product.name, variantLabel))}
                    onClick={() => {
                      void api.removeFromCart(product.id, variantId).then(setCart).catch((reason: unknown) => {
                        setError(errorText(reason, t.cart.removeFailed));
                      });
                    }}
                  />
                </article>
              ))}
            </section>
            <Card className="order-summary">
              <span className="eyebrow">{t.cart.summary}</span>
              <div><span>{t.subtotal}</span><strong>{money(subtotal)}</strong></div>
              <ShippingRows shipping={shipping} />
              <div><span>{t.tax}</span><span className="muted">{t.taxLater}</span></div>
              <div className="summary-total"><strong>{t.totalBeforeTax}</strong><strong>{money(subtotal + shippingTotal(shipping))}</strong></div>
              <Button appearance="primary" icon={<ArrowRightRegular />} iconPosition="after" onClick={() => navigate('/checkout')}>{t.cart.checkout}</Button>
              <p>{t.cart.shippingRule(wholeMoney(PER_SELLER), wholeMoney(FREE_OVER))}</p>
            </Card>
          </div>
          <Link to="/" className="back-link">{t.cart.keepShopping}</Link>
        </>
      )}
    </main>
  );
}
