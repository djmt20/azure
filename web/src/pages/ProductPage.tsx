import { useEffect, useState } from 'react';
import { Badge, Button, Tab, TabList, Text } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/index';
import type { Product } from '../api/types';
import { describePage, useI18n } from '../i18n';
import { PageLoading } from '../components/PageLoading';
import { FREE_OVER, PER_SELLER } from '../shipping';

interface ProductPageProps {
  onAdd: (product: Product, quantity?: number) => void;
}

export function ProductPage({ onAdd }: ProductPageProps) {
  const { language, t, money, wholeMoney, errorText } = useI18n();
  const { slug = 'hand-thrown-mug' } = useParams();
  const [product, setProduct] = useState<Product>();
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState('details');
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    void api.getProduct(slug).then((value) => {
      setProduct(value);
      if (!value) setError(t.product.gone);
    }).catch((reason: unknown) => setError(errorText(reason, t.product.loadFailed)));
  }, [slug]);
  useEffect(() => {
    if (!product) return undefined;
    describePage({ name: product.name, description: (language === 'fr' && product.descriptionFr) || product.description });
    return () => describePage();
  }, [product, language]);

  if (!product) return <main className="page-shell">{error ? <p role="alert">{error}</p> : <PageLoading label={t.product.loading} />}</main>;
  const french = language === 'fr' ? product.descriptionFr : undefined;
  const description = french || product.description;
  const inStock = product.inventory > 0;
  return (
    <main className="page-shell product-page">
      <Link to="/" className="back-link">{t.product.back}</Link>
      <section className="product-detail">
        <div className="product-detail-image">
          <img src={product.image} alt={product.imageAlt} />
          <span className="image-note">{t.product.imageNote}</span>
        </div>
        <div className="product-detail-info">
          <Badge appearance="tint" color="brand">{product.seller}</Badge>
          <h1>{product.name}</h1>
          <Text className="muted">{product.category}</Text>
          <p className="detail-price">{money(product.price)}</p>
          <p className="detail-summary">{description}</p>
          <div className="seller-note">
            <span className="maker-avatar">{product.seller.slice(0, 2).toUpperCase()}</span>
            <div><strong>{t.product.madeBy(product.seller)}</strong></div>
          </div>
          <div className="purchase-row">
            <label htmlFor="quantity">{t.product.quantity}</label>
            <select id="quantity" disabled={!inStock} value={quantity} onChange={(event) => setQuantity(Number(event.target.value))}>
              {[1, 2, 3].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          {inStock
            ? <Button appearance="primary" icon={<AddRegular />} onClick={() => onAdd(product, quantity)}>{t.product.add}</Button>
            : <p className="out-of-stock">{t.outOfStock}</p>}
          <p className="shipping-note">{t.product.shippingNote(wholeMoney(PER_SELLER), wholeMoney(FREE_OVER))}</p>
        </div>
      </section>
      <section className="product-information">
        <TabList selectedValue={activeTab} onTabSelect={(_, data) => setActiveTab(String(data.value))}>
          <Tab value="details">{t.product.tabDetails}</Tab><Tab value="shipping">{t.product.tabShipping}</Tab><Tab value="reviews">{t.product.tabReviews}</Tab>
        </TabList>
        {activeTab === 'details' && <><p>{description || t.product.noDescription}</p>{french && french !== product.description && <p className="translation-note">{t.product.translated}</p>}</>}
        {activeTab === 'shipping' && <p>{t.product.shippingInfo}</p>}
        {activeTab === 'reviews' && <p>{t.product.noReviews}</p>}
      </section>
    </main>
  );
}
