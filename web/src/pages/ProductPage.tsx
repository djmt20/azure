import { useEffect, useState } from 'react';
import { Badge, Button, Tab, TabList, Text } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api/index';
import type { Product } from '../api/types';
import { describePage, useI18n } from '../i18n';
import { PageLoading } from '../components/PageLoading';
import { ProductGallery } from '../components/ProductGallery';
import { FREE_OVER, PER_SELLER } from '../shipping';
import { findVariant, firstChoice, priceRange, quantityChoices, requestedQuantity } from '../variants';

interface ProductPageProps {
  onAdd: (product: Product, quantity?: number, variantId?: string) => void;
}

export function ProductPage({ onAdd }: ProductPageProps) {
  const { language, t, money, wholeMoney, errorText } = useI18n();
  const { slug = 'hand-thrown-mug' } = useParams();
  // Links from the cart and checkout name the variant in the order, so the page starts on it.
  const [search] = useSearchParams();
  const requestedVariant = search.get('variant');
  const carriedQuantity = requestedQuantity(search.get('quantity'));
  const [product, setProduct] = useState<Product>();
  const [quantity, setQuantity] = useState(1);
  const [choice, setChoice] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState('details');
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    void api.getProduct(slug).then((value) => {
      setProduct(value);
      setChoice(value ? firstChoice(value, requestedVariant) : []);
      setQuantity(carriedQuantity);
      if (!value) setError(t.product.gone);
    }).catch((reason: unknown) => setError(errorText(reason, t.product.loadFailed)));
  }, [slug, requestedVariant, carriedQuantity]);
  useEffect(() => {
    if (!product) return undefined;
    const french = language === 'fr';
    describePage({ name: product.name, description: (french && product.shortDescriptionFr) || product.shortDescription || (french && product.descriptionFr) || product.description });
    return () => describePage();
  }, [product, language]);

  if (!product) return <main className="page-shell">{error ? <p role="alert">{error}</p> : <PageLoading label={t.product.loading} />}</main>;
  const description = (language === 'fr' && product.descriptionFr) || product.description;
  const summary = (language === 'fr' && product.shortDescriptionFr) || product.shortDescription;
  const variant = product.variants.length ? findVariant(product, choice) : undefined;
  const inStock = (variant ?? product).inventory > 0;
  const [low, high] = priceRange(product);
  // Until a choice is made, a product whose variants differ in price shows where its prices start.
  const price = variant ? money(variant.price, product.currency) : low === high ? money(low, product.currency) : t.product.from(money(low, product.currency));
  /** Whether this value, with the choices above it, leads to anything in stock. Later choices may still change. */
  const available = (index: number, value: string) => product.variants.some((option) => option.inventory > 0
    && option.values[index] === value && choice.slice(0, index).every((chosen, position) => option.values[position] === chosen));
  return (
    <main className="page-shell product-page">
      <Link to="/" className="back-link">{t.product.back}</Link>
      <section className="product-detail">
        <ProductGallery images={product.images} alt={product.imageAlt} />
        <div className="product-detail-info">
          <Badge appearance="tint" color="brand">{product.seller}</Badge>
          <h1>{product.name}</h1>
          <Text className="muted">{product.category}</Text>
          <p className="detail-price" aria-live="polite">{price}</p>
          {summary && <p className="detail-summary">{summary}</p>}
          <div className="seller-note">
            <span className="maker-avatar">{product.seller.slice(0, 2).toUpperCase()}</span>
            <div><strong>{t.product.madeBy(product.seller)}</strong></div>
          </div>
          <div className="purchase-options">
            {product.options.map((option, index) => (
              <div className="purchase-row variant-row" key={option.name}>
                <label htmlFor={`option-${index}`}>{option.name}</label>
                <select id={`option-${index}`} value={choice[index] ?? ''} onChange={(event) => { const value = event.target.value; setChoice((current) => current.map((old, position) => (position === index ? value : old))); }}>
                  {option.values.map((value) => <option key={value} value={value}>{available(index, value) ? value : t.product.soldOut(value)}</option>)}
                </select>
              </div>
            ))}
            <div className="purchase-row">
              <label htmlFor="quantity">{t.product.quantity}</label>
              <select id="quantity" disabled={!inStock} value={quantity} onChange={(event) => setQuantity(Number(event.target.value))}>
                {quantityChoices(quantity).map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>
          </div>
          {inStock && api.getCurrentUser()?.role === 'admin'
            ? <p className="admin-cannot-shop">{t.adminCannotShop}</p>
            : inStock
            ? <Button appearance="primary" icon={<AddRegular />} onClick={() => onAdd(product, quantity, variant?.id)}>{t.product.add}</Button>
            : <p className="out-of-stock">{t.outOfStock}</p>}
          <p className="shipping-note">{t.product.shippingNote(wholeMoney(PER_SELLER, product.currency), wholeMoney(FREE_OVER, product.currency))}</p>
        </div>
      </section>
      <section className="product-information">
        <TabList selectedValue={activeTab} onTabSelect={(_, data) => setActiveTab(String(data.value))}>
          <Tab value="details">{t.product.tabDetails}</Tab><Tab value="shipping">{t.product.tabShipping}</Tab><Tab value="reviews">{t.product.tabReviews}</Tab>
        </TabList>
        {activeTab === 'details' && <p className="detail-description">{description || t.product.noDescription}</p>}
        {activeTab === 'shipping' && <p>{t.product.shippingInfo}</p>}
        {activeTab === 'reviews' && <p>{t.product.noReviews}</p>}
      </section>
    </main>
  );
}
