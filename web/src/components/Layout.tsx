import { useEffect } from 'react';
import { Button, Text } from '@fluentui/react-components';
import { Cart24Regular, Search24Regular } from '@fluentui/react-icons';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/index';
import type { MarketplaceUser } from '../api/types';
import { useCartCount } from '../cartCount';

interface LayoutProps {
  user: MarketplaceUser | null;
  onLogout: () => void;
}

const navigation = [
  { to: '/', label: 'Discover' },
  { to: '/cart', label: 'Cart' },
  { to: '/seller/dashboard', label: 'Seller Dashboard' },
  { to: '/orders', label: 'My purchases' },
];

export function Layout({ user, onLogout }: LayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const cartCount = useCartCount();
  const signedIn = user !== null;
  // The cart and checkout pages load the cart themselves. Elsewhere, moving between
  // pages refreshes the count, which also clears it once a payment empties the cart.
  const loadsOwnCart = location.pathname === '/cart' || location.pathname === '/checkout';
  useEffect(() => {
    if (signedIn && !loadsOwnCart) void api.getCart().catch(() => undefined);
  }, [signedIn, loadsOwnCart, location.pathname]);
  const isAuthPage = location.pathname === '/login' || location.pathname === '/create-account';

  if (isAuthPage) return <Outlet />;

  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/" aria-label="Hearth and Hand home">
          <span className="brand-mark">HH</span>
          <span>Hearth <span className="brand-amp">&amp;</span> Hand</span>
        </Link>
        <div className="header-actions">
          <Button appearance="subtle" icon={<Search24Regular />} aria-label="Search products" onClick={() => navigate('/#products')} />
          <Button as="a" href="/cart" appearance="subtle" icon={<span className="cart-icon"><Cart24Regular />{cartCount > 0 && <span className="cart-count">{cartCount > 99 ? '99+' : cartCount}</span>}</span>} aria-label={cartCount > 0 ? `View cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}` : 'View cart'} />
          {user ? (
            <button className="avatar-button" onClick={onLogout} title={`Sign out ${user.name}`}>
              {user.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
            </button>
          ) : <Button appearance="subtle" onClick={() => navigate('/login')}>Sign in</Button>}
        </div>
      </header>
      <nav className="primary-nav" aria-label="Main navigation">
        {navigation.map((item) => (
          <NavLink key={item.to} className={({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`} to={item.to} end={item.to === '/'}>
            {item.label}
          </NavLink>
        ))}
        <Text className="nav-tagline">Independent makers, thoughtfully collected.</Text>
      </nav>
      <Outlet />
    </div>
  );
}
