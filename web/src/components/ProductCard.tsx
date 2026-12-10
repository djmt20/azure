import { Badge, Button, Card, CardPreview, Text } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons';
import { Link } from 'react-router-dom';
import type { Product } from '../api/types';

interface ProductCardProps {
  product: Product;
  onAdd: (product: Product) => void;
}

export function ProductCard({ product, onAdd }: ProductCardProps) {
  const badgeColor = product.inventory === 0 ? 'warning' : 'success';
  return (
    <Card className="product-card">
      <CardPreview className="product-card-image-wrap">
        <Link to={`/products/${product.slug}`} aria-label={`View ${product.name}`}>
          <img className="product-card-image" src={product.image} alt={product.imageAlt} loading="lazy" />
        </Link>
      </CardPreview>
      <div className="product-card-content">
        <div className="product-card-heading">
          <div>
            <Text className="product-category">{product.category}</Text>
            <Link className="product-name" to={`/products/${product.slug}`}>{product.name}</Link>
          </div>
          <Text className="product-price">${product.price.toFixed(2)}</Text>
        </div>
        <div className="product-seller-row">
          <Text className="muted">{product.seller}</Text>
        </div>
        <div className="product-card-bottom">
          <Badge appearance="tint" color={badgeColor}>{product.status}</Badge>
          <Button appearance="subtle" icon={<AddRegular />} aria-label={`Add ${product.name} to cart`} onClick={() => onAdd(product)} />
        </div>
      </div>
    </Card>
  );
}
