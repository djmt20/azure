import { useEffect, useState } from 'react';
import { Button, Text } from '@fluentui/react-components';
import { ArrowRightRegular } from '@fluentui/react-icons';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/index';
import type { Product } from '../api/types';
import { useI18n } from '../i18n';
import { PageLoading } from '../components/PageLoading';
import { ProductCard } from '../components/ProductCard';
import { matchesSearch, openSearchBox, SEARCH_BOX_ID } from '../productSearch';

interface DiscoverPageProps {
  onAdd: (product: Product) => void;
}

export function DiscoverPage({ onAdd }: DiscoverPageProps) {
  const { t, errorText } = useI18n();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    void api.getProducts().then(setProducts).catch((reason: unknown) => {
      setError(errorText(reason, t.discover.loadFailed));
    }).finally(() => setLoading(false));
  }, []);

  // Set by the search icon on other pages.
  const { state, pathname } = useLocation();
  const navigate = useNavigate();
  const searching = Boolean((state as { search?: boolean } | null)?.search);
  useEffect(() => {
    if (!searching) return;
    openSearchBox();
    // Done, so that refreshing the page does not jump here again.
    navigate(pathname, { replace: true, state: null });
  }, [searching, pathname, navigate]);

  const categories = [...new Set(products.map((product) => product.category))].sort();
  const filteredProducts = products.filter((product) => {
    const matchesSelection = selectedCategory === 'all' || product.category === selectedCategory;
    return matchesSelection && matchesSearch(product, search);
  });

  return (
    <main className="page-shell">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">{t.discover.heroEyebrow}</span>
          <h1>{t.discover.heroTitle}</h1>
          <p>{t.discover.heroText}</p>
          <Button appearance="primary" as="a" href="#products" icon={<ArrowRightRegular />} iconPosition="after">{t.discover.heroButton}</Button>
        </div>
        <div className="hero-image" role="img" aria-label={t.discover.heroImage} />
        <div className="hero-stamp"><span>{t.discover.stampTop}</span><strong>{t.discover.stampBottom}</strong></div>
      </section>
      <section id="products" className="content-section">
        <div className="section-heading discover-heading">
          <div><span className="eyebrow">{t.discover.eyebrow}</span><h2>{t.discover.title}</h2></div>
          <div className="discover-tools">
            <label className="category-search">
              <span>{t.discover.search}</span>
              <input
                type="search"
                id={SEARCH_BOX_ID}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t.discover.searchPlaceholder}
              />
            </label>
            <label className="category-filter">
              <span>{t.discover.category}</span>
              <select value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)}>
                <option value="all">{t.discover.allCategories}</option>
                {categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            {!loading && <Text className="muted">{t.discover.count(filteredProducts.length)}</Text>}
          </div>
        </div>
        <div className="product-grid">
          {filteredProducts.map((product) => <ProductCard key={product.id} product={product} onAdd={onAdd} />)}
        </div>
        {error && <p role="alert" className="form-error">{error}</p>}
        {loading && <PageLoading label={t.discover.loading} />}
        {!loading && !error && filteredProducts.length === 0 && (
          <p className="no-orders">
            {products.length === 0
              ? t.discover.none
              : search.trim() ? t.discover.noneFound : t.discover.noneInCategory}
          </p>
        )}
        <div className="maker-callout">
          <div><span className="eyebrow">{t.discover.calloutEyebrow}</span><h2>{t.discover.calloutTitle}</h2></div>
          <Link className="text-link" to="/seller/dashboard">{t.discover.calloutLink} <ArrowRightRegular /></Link>
        </div>
      </section>
    </main>
  );
}
