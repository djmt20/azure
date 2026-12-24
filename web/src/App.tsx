import { useEffect, useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Toast, ToastTitle, Toaster, useId, useToastController } from '@fluentui/react-components';
import { api } from './api/index';
import type { MarketplaceUser, Product } from './api/types';
import { useI18n } from './i18n';
import { Layout } from './components/Layout';
import { ScrollToTop } from './components/ScrollToTop';
import { AuthPages } from './pages/AuthPages';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordResetPages';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { OrdersPage } from './pages/OrdersPage';
import { ProductPage } from './pages/ProductPage';
import { SellerDashboardPage } from './pages/SellerDashboardPage';

export default function App() {
  const { language, t, errorText } = useI18n();
  const [user, setUser] = useState<MarketplaceUser | null>(null);
  const toasterId = useId('app-toaster');
  const { dispatchToast } = useToastController(toasterId);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [firstPath] = useState(pathname);
  useEffect(() => {
    // These describe the page the visitor arrived on. Browsers also use them when someone shares a page.
    if (pathname !== firstPath) document.querySelectorAll('link[rel="canonical"], link[hreflang], meta[property^="og:"], script[type="application/ld+json"]').forEach((tag) => tag.remove());
  }, [pathname, firstPath]);
  useEffect(() => { void api.restoreSession().then(setUser); }, []);
  const userId = user?.id;
  useEffect(() => {
    // Only emails depend on this, so a failure is left for the next visit.
    if (userId) void api.saveLanguage(userId, language).catch(() => undefined);
  }, [userId, language]);

  const addToCart = async (product: Product, quantity = 1, variantId?: string) => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (user.role === 'admin') {
      dispatchToast(<Toast><ToastTitle>{t.adminCannotShop}</ToastTitle></Toast>, { intent: 'error' });
      return;
    }
    try {
      await api.addToCart(product, quantity, variantId);
      dispatchToast(<Toast><ToastTitle>{t.toast.added(product.name)}</ToastTitle></Toast>, { intent: 'success', timeout: 2400 });
      if (/^(\/fr)?\/products\/./.test(window.location.pathname)) navigate('/cart');
    } catch (reason) {
      dispatchToast(<Toast><ToastTitle>{errorText(reason, t.toast.addFailed)}</ToastTitle></Toast>, { intent: 'error' });
    }
  };

  const logout = () => {
    api.logout();
    setUser(null);
  };

  return (
    <>
      <Toaster toasterId={toasterId} position="top-end" />
      <ScrollToTop />
      <Routes>
        <Route element={<Layout user={user} onLogout={logout} />}>
          <Route path="/" element={<DiscoverPage onAdd={(product) => void addToCart(product)} />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/checkout/success" element={<CheckoutPage />} />
          <Route path="/products/:slug" element={<ProductPage onAdd={(product, quantity, variantId) => void addToCart(product, quantity, variantId)} />} />
          <Route path="/fr/products/:slug" element={<ProductPage onAdd={(product, quantity, variantId) => void addToCart(product, quantity, variantId)} />} />
          <Route path="/seller/dashboard" element={<SellerDashboardPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/login" element={<AuthPages onAuthenticated={() => setUser(api.getCurrentUser())} />} />
          <Route path="/create-account" element={<AuthPages onAuthenticated={() => setUser(api.getCurrentUser())} />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage onAuthenticated={() => setUser(api.getCurrentUser())} />} />
          <Route path="*" element={<DiscoverPage onAdd={(product) => void addToCart(product)} />} />
        </Route>
      </Routes>
      <footer className="site-footer"><span>Hearth &amp; Hand</span><span>{t.tagline}</span><span>{t.footerMotto}</span></footer>
    </>
  );
}
