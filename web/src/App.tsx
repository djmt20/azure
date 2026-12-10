import { useEffect, useState } from 'react';
import { Route, Routes, useNavigate } from 'react-router-dom';
import { Toast, ToastTitle, Toaster, useId, useToastController } from '@fluentui/react-components';
import { api } from './api/index';
import type { MarketplaceUser, Product } from './api/types';
import { Layout } from './components/Layout';
import { AuthPages } from './pages/AuthPages';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { OrdersPage } from './pages/OrdersPage';
import { ProductPage } from './pages/ProductPage';
import { SellerDashboardPage } from './pages/SellerDashboardPage';

export default function App() {
  const [user, setUser] = useState<MarketplaceUser | null>(null);
  const toasterId = useId('app-toaster');
  const { dispatchToast } = useToastController(toasterId);
  const navigate = useNavigate();
  useEffect(() => { void api.restoreSession().then(setUser); }, []);

  const addToCart = async (product: Product, quantity = 1) => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await api.addToCart(product, quantity);
      dispatchToast(<Toast><ToastTitle>{product.name} added to your cart</ToastTitle></Toast>, { intent: 'success', timeout: 2400 });
      if (window.location.pathname.startsWith('/products/')) navigate('/cart');
    } catch (reason) {
      dispatchToast(<Toast><ToastTitle>{reason instanceof Error ? reason.message : 'Could not add this item.'}</ToastTitle></Toast>, { intent: 'error' });
    }
  };

  const logout = () => {
    api.logout();
    setUser(null);
  };

  return (
    <>
      <Toaster toasterId={toasterId} position="top-end" />
      <Routes>
        <Route element={<Layout user={user} onLogout={logout} />}>
          <Route path="/" element={<DiscoverPage onAdd={(product) => void addToCart(product)} />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/checkout/success" element={<CheckoutPage />} />
          <Route path="/products/:slug" element={<ProductPage onAdd={(product, quantity) => void addToCart(product, quantity)} />} />
          <Route path="/seller/dashboard" element={<SellerDashboardPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/login" element={<AuthPages onAuthenticated={() => setUser(api.getCurrentUser())} />} />
          <Route path="/create-account" element={<AuthPages onAuthenticated={() => setUser(api.getCurrentUser())} />} />
          <Route path="*" element={<DiscoverPage onAdd={(product) => void addToCart(product)} />} />
        </Route>
      </Routes>
      <footer className="site-footer"><span>Hearth &amp; Hand</span><span>Independent makers, thoughtfully collected.</span><span>Small batch. Big heart.</span></footer>
    </>
  );
}
