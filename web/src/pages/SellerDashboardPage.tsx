import { useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Text } from '@fluentui/react-components';
import {
  AddRegular,
  ArrowUpRightRegular,
  BoxRegular,
  DeleteRegular,
  DismissRegular,
  EditRegular,
  StoreMicrosoftRegular,
} from '@fluentui/react-icons';
import { ApiError } from '../api/client';
import { api } from '../api/index';
import type { CreateSellerInput, Product, SellerDashboardData, SellerCountry, SellerOrder, SellerPaymentStatus, SellerProductInput } from '../api/types';

type DashboardView = 'overview' | 'listings' | 'orders';

const emptyProduct: SellerProductInput = {
  name: '',
  slug: '',
  description: '',
  category: '',
  price: 0,
  inventory: 0,
  imageUrl: '',
};

function slugify(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function SellerDashboardPage() {
  const [dashboard, setDashboard] = useState<SellerDashboardData>();
  const [products, setProducts] = useState<Product[]>([]);
  const [paymentStatus, setPaymentStatus] = useState<SellerPaymentStatus>();
  const [country, setCountry] = useState<SellerCountry | ''>('');
  const [view, setView] = useState<DashboardView>(
    () => new URLSearchParams(window.location.search).get('view') === 'orders' ? 'orders' : 'listings',
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SellerProductInput>(emptyProduct);
  const [productSlugTouched, setProductSlugTouched] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [profileMissing, setProfileMissing] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [storefrontSlugTouched, setStorefrontSlugTouched] = useState(false);
  const [sellerForm, setSellerForm] = useState<CreateSellerInput>({
    displayName: '',
    bio: '',
    storefrontSlug: '',
  });
  const user = api.getCurrentUser();
  const isAdmin = user?.role === 'admin';

  const loadDashboard = async () => {
    const [nextDashboard, nextProducts, nextPaymentStatus] = await Promise.all([
      api.getSellerDashboard(),
      api.getSellerProducts(),
      api.getSellerPaymentStatus(),
    ]);
    setDashboard(nextDashboard);
    setProducts(nextProducts);
    setPaymentStatus(nextPaymentStatus);
  };

  useEffect(() => {
    void loadDashboard().catch((reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 403) {
        setProfileMissing(true);
        setError('');
        return;
      }
      setError(reason instanceof Error ? reason.message : 'Your seller workspace could not be loaded.');
    });
    if (new URLSearchParams(window.location.search).get('payments') === 'refresh') {
      window.history.replaceState(null, '', window.location.pathname);
      void api.createSellerPaymentOnboarding()
        .then((onboarding) => window.location.assign(onboarding.url))
        .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Stripe onboarding could not be restarted.'));
    }
  }, []);

  const createSellerProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (sellerForm.storefrontSlug.length < 2) {
      setError('Storefront URL must contain at least 2 letters or numbers.');
      return;
    }
    setProfileSaving(true);
    setError('');
    try {
      await api.createSeller(sellerForm);
      setProfileMissing(false);
      await loadDashboard();
      setNotice('Your seller profile is ready. Add your first product to get started.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Your seller profile could not be created.');
    } finally {
      setProfileSaving(false);
    }
  };

  const connectSellerPayments = async () => {
    setError('');
    if (!paymentStatus?.connected && !country) {
      setError('Choose the country where your business is based.');
      return;
    }
    try {
      const onboarding = await api.createSellerPaymentOnboarding(country || undefined);
      window.location.assign(onboarding.url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Stripe onboarding could not be started.');
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setProductSlugTouched(false);
    setForm(emptyProduct);
    setEditorOpen(true);
    setError('');
    setNotice('');
  };

  const openEdit = (product: Product) => {
    setEditingId(product.id);
    setProductSlugTouched(true);
    setForm({
      name: product.name,
      slug: product.slug,
      description: product.description,
      category: product.category,
      price: product.price,
      inventory: product.inventory,
      imageUrl: product.image,
    });
    setEditorOpen(true);
    setError('');
    setNotice('');
  };

  const closeEditor = () => {
    setEditorOpen(false);
    setEditingId(null);
    setForm(emptyProduct);
  };

  const submitProduct = async (event: FormEvent) => {
    event.preventDefault();
    if (form.slug.length < 2) {
      setError('URL slug must contain at least 2 letters or numbers.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = editingId
        ? await api.updateSellerProduct(editingId, form)
        : await api.createSellerProduct(form);
      setProducts((current) => editingId
        ? current.map((product) => product.id === editingId ? saved : product)
        : [saved, ...current]);
      setNotice(editingId ? `${saved.name} was updated.` : `${saved.name} was added to your catalogue.`);
      closeEditor();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The product could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const removeProduct = async (product: Product) => {
    if (!window.confirm(`Delete ${product.name} from your product listings? This cannot be undone.`)) return;
    setDeletingId(product.id);
    setError('');
    try {
      await api.deleteSellerProduct(product.id);
      setProducts((current) => current.filter((item) => item.id !== product.id));
      setNotice(`${product.name} was deleted from your listings.`);
      if (editingId === product.id) closeEditor();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The product could not be deleted.');
    } finally {
      setDeletingId(null);
    }
  };

  const updateRefund = async (order: SellerOrder, question: string, action: () => Promise<string>) => {
    if (!window.confirm(question)) return;
    setRefundingId(order.id);
    setError('');
    setNotice('');
    try {
      setNotice(await action());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The order could not be updated.');
    }
    // Reload either way: a refund that stopped partway shows as pending.
    await loadDashboard().catch(() => undefined);
    setRefundingId(null);
    // The result is shown above the table, which can be out of view.
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const refundOrder = (order: SellerOrder) => updateRefund(
    order,
    `Refund ${order.buyer} for ${order.product}?\n\nThey get back everything they paid for this order, including shipping and tax. The payout to ${order.seller} is taken back from their Stripe balance. This cannot be undone.`,
    async () => {
      const refunded = await api.refundSellerOrder(order.id);
      return `${order.buyer} was refunded $${(refunded.refundedTotal ?? 0).toFixed(2)}. It can take 5 to 10 business days to reach them.`;
    },
  );

  const requestRefund = (order: SellerOrder) => updateRefund(
    order,
    `Ask the marketplace to refund ${order.buyer} for ${order.product}?\n\nIf it is approved, they get back everything they paid for this order, including shipping and tax, and your payout for it is taken back from your Stripe balance.`,
    async () => {
      await api.refundSellerOrder(order.id);
      return 'Your refund request was sent. Nothing is refunded until the marketplace approves it.';
    },
  );

  const cancelRequest = (order: SellerOrder) => updateRefund(
    order,
    isAdmin ? `Decline the request from ${order.seller} to refund ${order.buyer}?` : `Withdraw your request to refund ${order.buyer}?`,
    async () => {
      await api.cancelRefundRequest(order.id);
      return isAdmin ? 'The refund request was declined. No money moved.' : 'Your refund request was withdrawn.';
    },
  );

  const settleRefund = (order: SellerOrder) => updateRefund(
    order,
    `Have you already paid ${order.buyer} back $${(order.refundedTotal ?? 0).toFixed(2)} another way?\n\nThis only records it. It does not send any money.`,
    async () => {
      await api.settleRejectedRefund(order.id);
      return `${order.buyer}’s order is marked as refunded.`;
    },
  );

  const refundActions = (order: SellerOrder) => {
    const action = (label: string, name: string, run: (order: SellerOrder) => Promise<void>) => (
      <Button appearance="secondary" size="small" aria-label={`${name} ${order.id}`} disabled={refundingId !== null} onClick={() => void run(order)}>{label}</Button>
    );
    switch (order.status) {
      case 'Refunded':
      case 'Cancelled':
        return null;
      case 'Refund requested':
        return isAdmin
          ? <>{action('Approve', 'Approve refund for order', refundOrder)}{action('Decline', 'Decline refund for order', cancelRequest)}</>
          : action('Withdraw', 'Withdraw refund request for order', cancelRequest);
      case 'Refund pending':
        return isAdmin ? action('Finish refund', 'Finish refund for order', refundOrder) : null;
      case 'Refund rejected':
        return isAdmin ? action('Mark as repaid', 'Mark as repaid order', settleRefund) : null;
      default:
        return isAdmin ? action('Refund', 'Refund order', refundOrder) : action('Request refund', 'Request refund for order', requestRefund);
    }
  };
  const refundRequests = isAdmin ? dashboard?.orders.filter((order) => order.status === 'Refund requested').length ?? 0 : 0;

  if (!dashboard) {
    if (!user) {
      return <main className="seller-onboarding-shell"><section className="seller-onboarding"><span className="eyebrow">Seller workspace</span><h1>Make room for your work.</h1><p>Sign in to create your storefront and manage products, inventory, and orders.</p><Button appearance="primary" onClick={() => window.location.assign('/login')}>Sign in</Button><Button appearance="secondary" onClick={() => window.location.assign('/create-account')}>Create account</Button></section></main>;
    }
    if (profileMissing) {
      return <main className="seller-onboarding-shell"><section className="seller-onboarding">
        <span className="eyebrow">Set up your studio</span><h1>Create your seller profile</h1><p>Give shoppers a clear name and a short introduction before you add your first product.</p>
        <form className="seller-profile-form" onSubmit={createSellerProfile}>
          <label>Store name<input required maxLength={100} value={sellerForm.displayName} onChange={(event) => { const displayName = event.target.value; setSellerForm((current) => ({ ...current, displayName, storefrontSlug: storefrontSlugTouched ? current.storefrontSlug : slugify(displayName) })); }} /></label>
          <label>Storefront URL<input required minLength={2} maxLength={80} value={sellerForm.storefrontSlug} aria-describedby="storefront-url-help" onChange={(event) => { setStorefrontSlugTouched(true); setSellerForm({ ...sellerForm, storefrontSlug: slugify(event.target.value) }); }} /><small id="storefront-url-help" className="seller-field-help">Use 2-80 lowercase letters, numbers, or single hyphens.</small></label>
          <label>About your studio<textarea maxLength={2000} rows={4} value={sellerForm.bio} onChange={(event) => setSellerForm({ ...sellerForm, bio: event.target.value })} /></label>
          {error && <p role="alert" className="form-error">{error}</p>}
          <Button appearance="primary" type="submit" disabled={profileSaving}>{profileSaving ? 'Creating profile…' : 'Create seller profile'}</Button>
        </form>
      </section></main>;
    }
    return <main className="page-shell"><p role={error ? 'alert' : undefined}>{error || 'Loading your studio…'}</p></main>;
  }

  return (
    <div className="dashboard-layout">
      <aside className="seller-sidebar" aria-label="Seller workspace">
        <span className="eyebrow">Your studio</span>
        <Button appearance="subtle" icon={<StoreMicrosoftRegular />} className={view === 'overview' ? 'sidebar-selected' : ''} aria-current={view === 'overview' ? 'page' : undefined} onClick={() => setView('overview')}>Overview</Button>
        <Button appearance="subtle" icon={<BoxRegular />} className={view === 'listings' ? 'sidebar-selected' : ''} aria-current={view === 'listings' ? 'page' : undefined} onClick={() => setView('listings')}>Listings</Button>
        <Button appearance="subtle" icon={<ArrowUpRightRegular />} className={view === 'orders' ? 'sidebar-selected' : ''} aria-current={view === 'orders' ? 'page' : undefined} onClick={() => setView('orders')}>Customer orders</Button>
        <span className="eyebrow sidebar-subhead">Account</span>
        <Button appearance="subtle" icon={<StoreMicrosoftRegular />} className="sidebar-storefront" onClick={() => window.location.assign('/')}>Storefront</Button>
        <div className="seller-sidebar-note"><span className="maker-avatar">{isAdmin ? 'AD' : dashboard.storefront.slice(0, 2).toUpperCase()}</span><span>{dashboard.storefront}<small>{isAdmin ? 'Admin account' : 'Maker account'}</small></span></div>
      </aside>
      <main className="dashboard-main">
        <div className="section-heading page-title">
          <div>
            <span className="eyebrow">Seller workspace</span>
            <h1>{view === 'listings' ? 'Product listings' : view === 'orders' ? 'Customer orders' : dashboard.storefront}</h1>
          </div>
          {view === 'listings' && !isAdmin && <Button appearance="primary" icon={<AddRegular />} onClick={openCreate}>Add product</Button>}
          {view !== 'listings' && <Button appearance="primary" icon={<BoxRegular />} onClick={() => setView('listings')}>Manage product listings</Button>}
        </div>

        {error && <p role="alert" className="form-error">{error}</p>}
        {notice && <p role="status" className="seller-success">{notice}</p>}
        {!isAdmin && paymentStatus && (!paymentStatus.ready || paymentStatus.onboardingComplete === false) && <div className="seller-payment-banner"><div><strong>Stripe onboarding: {paymentStatus.connected ? paymentStatus.status : 'not started'}</strong><p>{paymentStatus.requirementsStatus ? `Requirements: ${paymentStatus.requirementsStatus.replaceAll('_', ' ')}.` : 'Complete onboarding to receive payments.'}</p></div>{!paymentStatus.connected && <label className="seller-country">Business country<select value={country} onChange={(event) => setCountry(event.target.value as SellerCountry | '')}><option value="" disabled>Choose country</option><option value="CA">Canada</option><option value="US">United States</option></select><small className="seller-field-help">This can’t be changed later.</small></label>}<Button appearance="primary" onClick={() => void connectSellerPayments()}>{paymentStatus.connected ? 'Continue Stripe setup' : 'Onboard to collect payments'}</Button></div>}
        {!isAdmin && paymentStatus?.ready && paymentStatus.onboardingComplete !== false && <p role="status" className="seller-payment-ready">Stripe onboarding complete. Payments are ready.</p>}

        {refundRequests > 0 && <div className="seller-payment-banner"><strong>{refundRequests === 1 ? '1 refund request is' : `${refundRequests} refund requests are`} waiting for your approval.</strong>{view !== 'orders' && <Button appearance="primary" onClick={() => setView('orders')}>Review</Button>}</div>}

        <div className="metric-grid">
          <div className="metric-card"><Text className="muted">Live products</Text><strong>{products.length}</strong></div>
          <div className="metric-card"><Text className="muted">Available units</Text><strong>{products.reduce((total, product) => total + product.inventory, 0)}</strong></div>
          <div className="metric-card"><Text className="muted">Open orders</Text><strong>{dashboard.openOrders}</strong></div>
        </div>

        {view === 'listings' && (
          <section className="seller-listings" aria-labelledby="listings-heading">
            {editorOpen && (
              <form className="seller-product-editor" onSubmit={submitProduct}>
                <div className="editor-heading">
                  <div><span className="eyebrow">Catalogue</span><h2>{editingId ? 'Edit product' : 'Add a product'}</h2></div>
                  <Button appearance="subtle" icon={<DismissRegular />} aria-label="Close product editor" type="button" onClick={closeEditor} />
                </div>
                <div className="seller-form-grid">
                  <label>Product name<input required maxLength={200} value={form.name} onChange={(event) => { const name = event.target.value; setForm((current) => ({ ...current, name, slug: productSlugTouched ? current.slug : slugify(name) })); }} /></label>
                  <label>URL slug<input required minLength={2} maxLength={80} value={form.slug} aria-describedby="product-slug-help" onChange={(event) => { setProductSlugTouched(true); setForm({ ...form, slug: slugify(event.target.value) }); }} /><small id="product-slug-help" className="seller-field-help">Use 2-80 lowercase letters, numbers, or single hyphens.</small></label>
                  <label>Category<input required maxLength={100} value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} /></label>
                  <label>Price ($)<input required type="number" min="0" max="1000000" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: Number(event.target.value) })} /></label>
                  <label>Inventory<input required type="number" min="0" max="1000000" step="1" value={form.inventory} onChange={(event) => setForm({ ...form, inventory: Number(event.target.value) })} /></label>
                  <label className="seller-form-wide">Image URL<input type="url" maxLength={2048} placeholder="https://…" value={form.imageUrl} onChange={(event) => setForm({ ...form, imageUrl: event.target.value })} /></label>
                  <label className="seller-form-wide">Description<textarea maxLength={5000} rows={4} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
                </div>
                <div className="editor-actions"><Button appearance="secondary" type="button" onClick={closeEditor}>Cancel</Button><Button appearance="primary" type="submit" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Add product'}</Button></div>
              </form>
            )}

            <div className="section-heading dashboard-orders-heading">
              <div><span className="eyebrow">From your storefront</span><h2 id="listings-heading">Your listings</h2><p className="seller-listings-hint">Use Edit details to update product information, price, inventory, or image.</p></div>
              <Text className="muted">{products.length} products</Text>
            </div>
            <div className="table-scroll"><table role="table" className="data-table seller-products-table">
              <thead role="rowgroup"><tr role="row"><th role="columnheader">Product</th><th role="columnheader">Category</th><th role="columnheader">Price</th><th role="columnheader">Inventory</th><th role="columnheader">Status</th><th role="columnheader"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody role="rowgroup">
                {products.map((product) => <tr role="row" key={product.id}>
                  <td role="cell"><button type="button" className="seller-product-cell seller-product-cell-button" onClick={() => openEdit(product)} aria-label={`Edit details for ${product.name}`}>{product.image ? <img src={product.image} alt="" /> : <span className="seller-product-placeholder" aria-hidden="true">{product.name.slice(0, 2).toUpperCase()}</span>}<div><strong>{product.name}</strong><small>/{product.slug}</small></div></button></td>
                  <td role="cell" data-label="Category">{product.category}</td>
                  <td role="cell" data-label="Price">${product.price.toFixed(2)}</td>
                  <td role="cell" data-label="Inventory">{product.inventory}</td>
                  <td role="cell" data-label="Status"><Badge appearance="tint" color={product.inventory > 0 ? 'success' : 'warning'}>{product.inventory > 0 ? 'Live' : 'Out of stock'}</Badge></td>
                  <td role="cell"><div className="seller-product-actions"><Button appearance="secondary" size="small" icon={<EditRegular />} aria-label={`Edit details for ${product.name}`} onClick={() => openEdit(product)}>Edit details</Button><Button appearance="subtle" size="small" icon={<DeleteRegular />} className="seller-remove-product" aria-label={`Delete ${product.name}`} disabled={deletingId === product.id} onClick={() => void removeProduct(product)}>{deletingId === product.id ? 'Deleting…' : 'Delete'}</Button></div></td>
                </tr>)}
                {products.length === 0 && <tr role="row"><td role="cell" colSpan={6} className="no-orders">No products yet. Add your first listing to start selling.</td></tr>}
              </tbody>
            </table></div>
          </section>
        )}

        {view === 'overview' && (
          <div className="dashboard-bottom seller-overview-callout">
            <div><span className="eyebrow">Seller workspace</span><h2>Keep your shop in the loop.</h2><p>Add new work, adjust inventory, and keep product details current from one place.</p></div>
            {!isAdmin && <Button appearance="primary" icon={<AddRegular />} onClick={() => { setView('listings'); openCreate(); }}>Add product</Button>}
          </div>
        )}

        {view === 'orders' && (
          <section>
            <div className="section-heading dashboard-orders-heading"><div><span className="eyebrow">From your storefront</span><h2>Recent orders</h2></div></div>
            <div className="table-scroll"><table role="table" className="data-table">
              <thead role="rowgroup"><tr role="row"><th role="columnheader">Order</th><th role="columnheader">Buyer</th><th role="columnheader">Product</th><th role="columnheader">Status</th><th role="columnheader"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody role="rowgroup">
                {dashboard.orders.map((order) => <tr role="row" key={order.id}><td role="cell" data-label="Order">#{order.id}</td><td role="cell" data-label="Buyer">{order.buyer}</td><td role="cell" data-label="Product">{order.product}{isAdmin && <small className="order-refund-note">Sold by {order.seller} · ${order.total.toFixed(2)} before shipping and tax</small>}</td><td role="cell" data-label="Status"><Badge color={order.status === 'Delivered' ? 'success' : 'warning'} appearance="tint">{order.status}</Badge>{order.status === 'Refunded' && order.refundedTotal != null && <small className="order-refund-note">${order.refundedTotal.toFixed(2)} to buyer</small>}{order.status === 'Refund requested' && !isAdmin && <small className="order-refund-note">Waiting for the marketplace to approve it.</small>}{order.status === 'Refund rejected' && <small className="order-refund-note">The buyer’s bank rejected ${(order.refundedTotal ?? 0).toFixed(2)}. {isAdmin ? 'It is back in your Stripe balance: repay them another way.' : 'The marketplace needs to repay them another way.'}</small>}</td><td role="cell"><div className="seller-product-actions">{refundActions(order)}</div></td></tr>)}
                {dashboard.orders.length === 0 && <tr role="row"><td role="cell" colSpan={5} className="no-orders">No orders have been placed with this storefront yet.</td></tr>}
              </tbody>
            </table></div>
          </section>
        )}
      </main>
    </div>
  );
}
