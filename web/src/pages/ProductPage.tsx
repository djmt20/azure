import { useEffect, useState } from 'react';
import { Badge, Button, Tab, TabList, Text } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/index';
import type { Product } from '../api/types';

interface ProductPageProps {
  onAdd: (product: Product, quantity?: number) => void;
}

export function ProductPage({ onAdd }: ProductPageProps) {
  const { slug = 'hand-thrown-mug' } = useParams();
  const [product, setProduct] = useState<Product>();
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState('details');
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    void api.getProduct(slug).then((value) => {
      setProduct(value);
      if (!value) setError('This product is no longer available.');
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Product details could not be loaded.'));
  }, [slug]);

  if (!product) return <main className="page-shell"><p role={error ? 'alert' : undefined}>{error || 'Finding this maker’s piece…'}</p></main>;
  return (
    <main className="page-shell product-page">
      <Link to="/" className="back-link">← Back to discovering</Link>
      <section className="product-detail">
        <div className="product-detail-image">
          <img src={product.image} alt={product.imageAlt} />
          <span className="image-note">Handmade, never mass-produced</span>
        </div>
        <div className="product-detail-info">
          <Badge appearance="tint" color="brand">{product.seller}</Badge>
          <h1>{product.name}</h1>
          <Text className="muted">{product.category}</Text>
          <p className="detail-price">${product.price.toFixed(2)}</p>
          <p className="detail-summary">{product.description}</p>
          <div className="seller-note">
            <span className="maker-avatar">{product.seller.slice(0, 2).toUpperCase()}</span>
            <div><strong>Made by {product.seller}</strong></div>
          </div>
          <div className="purchase-row">
            <label htmlFor="quantity">Quantity</label>
            <select id="quantity" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))}>
              {[1, 2, 3].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <Button appearance="primary" disabled={product.inventory === 0} icon={<AddRegular />} onClick={() => onAdd(product, quantity)}>Add to cart</Button>
          <p className="shipping-note">Complimentary shipping on orders over $50 · Thoughtfully packed</p>
        </div>
      </section>
      <section className="product-information">
        <TabList selectedValue={activeTab} onTabSelect={(_, data) => setActiveTab(String(data.value))}>
          <Tab value="details">Details</Tab><Tab value="shipping">Shipping</Tab><Tab value="reviews">Reviews</Tab>
        </TabList>
        {activeTab === 'details' && <p>{product.description || 'The seller has not added a product description.'}</p>}
        {activeTab === 'shipping' && <p>Shipping information is provided by the seller during checkout.</p>}
        {activeTab === 'reviews' && <p>There are no reviews available for this product.</p>}
      </section>
    </main>
  );
}
