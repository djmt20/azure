import { Badge, Button, Card, CardPreview, Text } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import { Link } from 'react-router-dom';
import { api } from '../api/index';
import type { Product } from '../api/types';
import { useI18n } from '../i18n';
import { priceRange } from '../variants';

interface ProductCardProps {
  product: Product;
  onAdd: (product: Product) => void;
}

export function ProductCard({ product, onAdd }: ProductCardProps) {
  const { t, money } = useI18n();
  const inStock = product.inventory > 0;
  const [low, high] = priceRange(product);
  return (
    <Card className="product-card">
      <CardPreview className="product-card-image-wrap">
        <Link to={`/products/${product.slug}`} aria-label={t.discover.view(product.name)}>
          <img className="product-card-image" src={product.image} alt={product.imageAlt} loading="lazy" />
        </Link>
      </CardPreview>
      <div className="product-card-content">
        <div className="product-card-heading">
          <div>
            <Text className="product-category">{product.category}</Text>
            <Link className="product-name" to={`/products/${product.slug}`}>{product.name}</Link>
          </div>
          <Text className="product-price">{low === high ? money(low, product.currency) : t.product.from(money(low, product.currency))}</Text>
        </div>
        <div className="product-seller-row">
          <Text className="muted">{product.seller}</Text>
        </div>
        <div className="product-card-bottom">
          <Badge appearance="tint" color={inStock ? 'success' : 'warning'}>{inStock ? t.readyToShip : t.outOfStock}</Badge>
          {/* Admin accounts cannot shop, so they get no add button. */}
          {inStock && api.getCurrentUser()?.role !== 'admin' && (product.variants.length
            // A product with variants needs a choice first, which its page offers.
            ? <Link className="product-card-choose" to={`/products/${product.slug}`} aria-label={t.product.choose(product.name)}><AddRegular /></Link>
            : <Button appearance="subtle" icon={<AddRegular />} aria-label={t.discover.add(product.name)} onClick={() => onAdd(product)} />)}
        </div>
      </div>
    </Card>
  );
}
