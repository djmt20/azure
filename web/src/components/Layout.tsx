import { useEffect } from 'react';
import { Button, Text } from '@fluentui/react-components';
import { Cart24Regular, Person24Regular, Search24Regular } from '@fluentui/react-icons';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/index';
import type { MarketplaceUser } from '../api/types';
import { useCartCount } from '../cartCount';
import { useI18n } from '../i18n';
import { openSearchBox } from '../productSearch';
import { LanguageButton } from './LanguageButton';

interface LayoutProps {
  user: MarketplaceUser | null;
  onLogout: () => void;
}

const navigation = [
  { to: '/', label: 'discover' },
  { to: '/cart', label: 'cart' },
  { to: '/seller/dashboard', label: 'seller' },
  { to: '/orders', label: 'purchases' },
] as const;

export function Layout({ user, onLogout }: LayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useI18n();
  const cartCount = useCartCount();
  const signedIn = user !== null;
  // The cart and checkout pages load the cart themselves. Elsewhere, moving between
  // pages refreshes the count, which also clears it once a payment empties the cart.
  const loadsOwnCart = location.pathname === '/cart' || location.pathname === '/checkout';
  useEffect(() => {
    // Admin accounts have no cart.
    if (signedIn && user.role !== 'admin' && !loadsOwnCart) void api.getCart().catch(() => undefined);
  }, [signedIn, user?.role, loadsOwnCart, location.pathname]);
  const isAuthPage = ['/login', '/create-account', '/forgot-password', '/reset-password'].includes(location.pathname);

  if (isAuthPage) return <Outlet />;

  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/" aria-label={t.nav.home}>
          <span className="brand-mark">HH</span>
          <span>Hearth <span className="brand-amp">&amp;</span> Hand</span>
        </Link>
        <div className="header-actions">
          <LanguageButton />
          <Button appearance="subtle" icon={<Search24Regular />} className="header-search" aria-label={t.nav.search} onClick={() => { if (!openSearchBox()) navigate('/', { state: { search: true } }); }} />
          <Button as="a" href="/cart" appearance="subtle" icon={<span className="cart-icon"><Cart24Regular />{cartCount > 0 && <span className="cart-count">{cartCount > 99 ? '99+' : cartCount}</span>}</span>} aria-label={t.nav.viewCart(cartCount)} />
          {user ? (
            <button className="avatar-button" onClick={onLogout} title={t.nav.signOut(user.name)}>
              {user.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
            </button>
          ) : <Button appearance="subtle" className="sign-in-button" icon={<Person24Regular />} aria-label={t.signIn} onClick={() => navigate('/login')}><span className="sign-in-label">{t.signIn}</span></Button>}
        </div>
      </header>
      <nav className="primary-nav" aria-label={t.nav.main}>
        {navigation.map((item) => (
          <NavLink key={item.to} className={({ isActive }) => `nav-link${isActive || (item.to === '/' && location.pathname === '/fr') ? ' nav-link-active' : ''}`} to={item.to} end={item.to === '/'}>
            {t.nav[item.label]}
          </NavLink>
        ))}
        <Text className="nav-tagline">{t.tagline}</Text>
      </nav>
      <Outlet />
    </div>
  );
}
