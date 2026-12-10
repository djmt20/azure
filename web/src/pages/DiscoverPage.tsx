import { useEffect, useState } from 'react';
import { Button, Text } from '@fluentui/react-components';
import { ArrowRightRegular } from '@fluentui/react-icons';
import { Link } from 'react-router-dom';
import { api } from '../api/index';
import type { Product } from '../api/types';
import { ProductCard } from '../components/ProductCard';

interface DiscoverPageProps {
  onAdd: (product: Product) => void;
}

export function DiscoverPage({ onAdd }: DiscoverPageProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [categorySearch, setCategorySearch] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    void api.getProducts().then(setProducts).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : 'Products could not be loaded.');
    });
  }, []);

  const categories = [...new Set(products.map((product) => product.category))].sort();
  const normalizedCategorySearch = categorySearch.trim().toLocaleLowerCase();
  const filteredProducts = products.filter((product) => {
    const matchesSelection = selectedCategory === 'all' || product.category === selectedCategory;
    const matchesSearch = product.category.toLocaleLowerCase().includes(normalizedCategorySearch);
    return matchesSelection && matchesSearch;
  });

  return (
    <main className="page-shell">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Small-batch finds</span>
          <h1>Meet makers worth discovering</h1>
          <p>Objects with a story, selected from independent studios across the country.</p>
          <Button appearance="primary" as="a" href="#products" icon={<ArrowRightRegular />} iconPosition="after">Explore new arrivals</Button>
        </div>
        <div className="hero-image" role="img" aria-label="A warm, curated collection of handmade goods" />
        <div className="hero-stamp"><span>Made with</span><strong>intention</strong></div>
      </section>
      <section id="products" className="content-section">
        <div className="section-heading discover-heading">
          <div><span className="eyebrow">The maker edit</span><h2>Fresh from the studio</h2></div>
          <div className="discover-tools">
            <label className="category-search">
              <span>Search category</span>
              <input
                type="search"
                value={categorySearch}
                onChange={(event) => setCategorySearch(event.target.value)}
                placeholder="e.g. ceramics"
              />
            </label>
            <label className="category-filter">
              <span>Category</span>
              <select value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)}>
                <option value="all">All categories</option>
                {categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <Text className="muted">{filteredProducts.length} thoughtful {filteredProducts.length === 1 ? 'piece' : 'pieces'}</Text>
          </div>
        </div>
        <div className="product-grid">
          {filteredProducts.map((product) => <ProductCard key={product.id} product={product} onAdd={onAdd} />)}
        </div>
        {error && <p role="alert" className="form-error">{error}</p>}
        {!error && filteredProducts.length === 0 && (
          <p className="no-orders">
            {products.length === 0
              ? 'No products are available yet. Check back soon to discover independent makers.'
              : 'No products are available in this category.'}
          </p>
        )}
        <div className="maker-callout">
          <div><span className="eyebrow">A good thing, made slowly</span><h2>Every piece has a person behind it.</h2></div>
          <Link className="text-link" to="/seller/dashboard">Meet our makers <ArrowRightRegular /></Link>
        </div>
      </section>
    </main>
  );
}
