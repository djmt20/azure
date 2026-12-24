import { useEffect, useState, type FormEvent } from 'react';
import { Badge, Button, Text } from '@fluentui/react-components';
import {
  AddRegular,
  ArrowUpRightRegular,
  BoxRegular,
  DeleteRegular,
  DismissRegular,
  EditRegular,
  PeopleRegular,
  StoreMicrosoftRegular,
} from '@fluentui/react-icons';
import { ApiError } from '../api/client';
import { api } from '../api/index';
import type { AdminSeller, CreateSellerInput, Currency, Product, SellerDashboardData, SellerCountry, SellerOrder, SellerPaymentStatus, SellerProductInput } from '../api/types';
import { useI18n } from '../i18n';
import { PageLoading } from '../components/PageLoading';
import { percentOf, SellerFeeField } from '../components/SellerFeeField';
import { ContactNameField } from '../components/ContactNameField';
import { EmailCodeStep } from '../components/EmailCodeStep';
import { deliveryCountries } from '../regions';

type DashboardView = 'overview' | 'listings' | 'orders' | 'sellers';

import { optionsFrom, VariantEditor, variantInput, variantRowsFor, type OptionRow, type VariantCells } from '../components/VariantEditor';
const emptyProduct: SellerProductInput = {
  name: '',
  slug: '',
  shortDescription: '',
  description: '',
  category: '',
  price: 0,
  inventory: 0,
  imageUrl: '',
  extraImageUrls: [],
  options: [],
  variants: [],
};

/** The main picture and up to three more, as the API's MAX_EXTRA_IMAGES allows. The website takes only types from the shared package. */
const MAX_EXTRA_IMAGES = 3;
/** Box one is the main picture; the others are the extra ones. */
const pictureAt = (form: SellerProductInput, index: number) => (index === 0 ? form.imageUrl : form.extraImageUrls[index - 1] ?? '');
function withPicture(form: SellerProductInput, index: number, url: string): SellerProductInput {
  if (index === 0) return { ...form, imageUrl: url };
  const extra = Array.from({ length: MAX_EXTRA_IMAGES }, (_, position) => form.extraImageUrls[position] ?? '');
  extra[index - 1] = url;
  return { ...form, extraImageUrls: extra };
}

function slugify(value: string): string {
  // Keep accented letters as their plain form: « thé » becomes the, not th.
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function SellerDashboardPage() {
  const { language, t, money, errorText } = useI18n();
  const [dashboard, setDashboard] = useState<SellerDashboardData>();
  const [products, setProducts] = useState<Product[]>([]);
  const [paymentStatus, setPaymentStatus] = useState<SellerPaymentStatus>();
  const [country, setCountry] = useState<SellerCountry | ''>('');
  const [view, setView] = useState<DashboardView>(() => {
    const requested = new URLSearchParams(window.location.search).get('view');
    // Only admins have the sellers page.
    if (requested === 'sellers' && api.getCurrentUser()?.role === 'admin') return 'sellers';
    return requested === 'orders' ? 'orders' : 'listings';
  });
  const [sellers, setSellers] = useState<AdminSeller[]>();
  const [defaultFeeRate, setDefaultFeeRate] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SellerProductInput>(emptyProduct);
  const [optionRows, setOptionRows] = useState<OptionRow[]>([]);
  const [variantCells, setVariantCells] = useState<VariantCells>({});
  const hasVariants = optionsFrom(optionRows).length > 0;
  const [productSlugTouched, setProductSlugTouched] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [openingStripe, setOpeningStripe] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [savingCurrency, setSavingCurrency] = useState(false);
  const [profileMissing, setProfileMissing] = useState(false);
  /** A new seller confirms their email address with an emailed code before the setup form. */
  const [emailConfirmed, setEmailConfirmed] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [storefrontSlugTouched, setStorefrontSlugTouched] = useState(false);
  const [sellerForm, setSellerForm] = useState<CreateSellerInput>({
    displayName: '',
    contactName: '',
    bio: '',
    storefrontSlug: '',
  });
  const user = api.getCurrentUser();
  const isAdmin = user?.role === 'admin';
  // Loaded the first time an admin opens the page.
  useEffect(() => {
    if (!isAdmin || view !== 'sellers' || sellers) return;
    void api.getAdminSellers().then((list) => { setSellers(list.sellers); setDefaultFeeRate(list.defaultFeeRate); })
      .catch((reason: unknown) => setError(errorText(reason, t.seller.sellersFailed)));
  }, [isAdmin, view, sellers]);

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
      setError(errorText(reason, t.seller.loadFailed));
    });
    if (new URLSearchParams(window.location.search).get('payments') === 'refresh') {
      window.history.replaceState(null, '', window.location.pathname);
      setOpeningStripe(true);
      void api.createSellerPaymentOnboarding()
        .then((onboarding) => window.location.assign(onboarding.url))
        .catch((reason: unknown) => {
          setOpeningStripe(false);
          setError(errorText(reason, t.seller.stripeRestartFailed));
        });
    }
    // The browser's Back button can bring this page back exactly as it was left.
    const comeBack = (event: PageTransitionEvent) => { if (event.persisted) setOpeningStripe(false); };
    window.addEventListener('pageshow', comeBack);
    return () => window.removeEventListener('pageshow', comeBack);
  }, []);

  const createSellerProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (sellerForm.storefrontSlug.length < 2) {
      setError(t.seller.storeUrlShort);
      return;
    }
    setProfileSaving(true);
    setError('');
    try {
      await api.createSeller(sellerForm);
      setProfileMissing(false);
      await loadDashboard();
      setNotice(t.seller.profileReady);
    } catch (reason) {
      setError(errorText(reason, t.seller.profileFailed));
    } finally {
      setProfileSaving(false);
    }
  };

  const connectSellerPayments = async () => {
    setError('');
    if (!paymentStatus?.connected && !country) {
      setError(t.seller.countryMissing);
      return;
    }
    // Stays on after success, because Stripe's page takes a moment to replace this one.
    setOpeningStripe(true);
    try {
      const onboarding = await api.createSellerPaymentOnboarding(country || undefined);
      window.location.assign(onboarding.url);
    } catch (reason) {
      setOpeningStripe(false);
      setError(errorText(reason, t.seller.stripeFailed));
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setProductSlugTouched(false);
    setForm(emptyProduct);
    setOptionRows([]);
    setVariantCells({});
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
      shortDescription: product.shortDescription,
      description: product.description,
      category: product.category,
      price: product.price,
      inventory: product.inventory,
      imageUrl: product.images[0] ?? '',
      extraImageUrls: product.images.slice(1),
      options: product.options,
      variants: [],
    });
    const { rows, cells } = variantRowsFor(product);
    setOptionRows(rows);
    setVariantCells(cells);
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
      setError(t.seller.slugShort);
      return;
    }
    const chosen = variantInput(optionRows, variantCells, form, t);
    if ('problem' in chosen) {
      setError(chosen.problem);
      return;
    }
    const input = { ...form, ...chosen };
    setSaving(true);
    setError('');
    try {
      const saved = editingId
        ? await api.updateSellerProduct(editingId, input)
        : await api.createSellerProduct(input);
      setProducts((current) => editingId
        ? current.map((product) => product.id === editingId ? saved : product)
        : [saved, ...current]);
      setNotice(editingId ? t.seller.updated(saved.name) : t.seller.added(saved.name));
      closeEditor();
    } catch (reason) {
      setError(errorText(reason, t.seller.saveFailed));
    } finally {
      setSaving(false);
    }
  };

  // A seller's prices and payments are in their own currency; before the dashboard loads, assume US dollars.
  const currency: Currency = dashboard?.currency ?? 'usd';

  const changeCurrency = async (next: Currency) => {
    if (next === currency || !window.confirm(t.seller.confirmCurrency(t.currencyName[next]))) return;
    setSavingCurrency(true);
    setError('');
    setNotice('');
    try {
      const saved = await api.saveSellerCurrency(next);
      setDashboard((current) => current && { ...current, currency: saved });
      setProducts((current) => current.map((product) => ({ ...product, currency: saved })));
      setNotice(t.seller.currencySaved(t.currencyName[saved]));
    } catch (reason) {
      setError(errorText(reason, t.seller.currencyFailed));
    } finally {
      setSavingCurrency(false);
    }
  };

  const removeProduct = async (product: Product) => {
    if (!window.confirm(t.seller.confirmDelete(product.name))) return;
    setDeletingId(product.id);
    setError('');
    try {
      await api.deleteSellerProduct(product.id);
      setProducts((current) => current.filter((item) => item.id !== product.id));
      setNotice(t.seller.deleted(product.name));
      if (editingId === product.id) closeEditor();
    } catch (reason) {
      setError(errorText(reason, t.seller.deleteFailed));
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
      setError(errorText(reason, t.seller.orderFailed));
    }
    // Reload either way: a refund that stopped partway shows as pending.
    await loadDashboard().catch(() => undefined);
    setRefundingId(null);
    // The result is shown above the table, which can be out of view.
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const refundOrder = (order: SellerOrder) => updateRefund(
    order,
    t.seller.confirmRefund(order.buyer, order.product, order.seller),
    async () => {
      const refunded = await api.refundSellerOrder(order.id);
      return t.seller.refundDone(order.buyer, money(refunded.refundedTotal ?? 0, order.currency));
    },
  );

  const requestRefund = (order: SellerOrder) => updateRefund(
    order,
    t.seller.confirmRequest(order.buyer, order.product),
    async () => {
      await api.refundSellerOrder(order.id);
      return t.seller.requestDone;
    },
  );

  const cancelRequest = (order: SellerOrder) => updateRefund(
    order,
    isAdmin ? t.seller.confirmDecline(order.seller, order.buyer) : t.seller.confirmWithdraw(order.buyer),
    async () => {
      await api.cancelRefundRequest(order.id);
      return isAdmin ? t.seller.declineDone : t.seller.withdrawDone;
    },
  );

  const settleRefund = (order: SellerOrder) => updateRefund(
    order,
    t.seller.confirmRepaid(order.buyer, money(order.refundedTotal ?? 0, order.currency)),
    async () => {
      await api.settleRejectedRefund(order.id);
      return t.seller.repaidDone(order.buyer);
    },
  );

  const refundActions = (order: SellerOrder) => {
    const action = (label: string, describe: (id: string) => string, run: (order: SellerOrder) => Promise<void>) => (
      <Button appearance="secondary" size="small" aria-label={describe(order.id)} disabled={refundingId !== null} onClick={() => void run(order)}>{label}</Button>
    );
    switch (order.status) {
      case 'Refunded':
      case 'Cancelled':
        return null;
      case 'Refund requested':
        return isAdmin
          ? <>{action(t.seller.approve, t.seller.approveOrder, refundOrder)}{action(t.seller.decline, t.seller.declineOrder, cancelRequest)}</>
          : action(t.seller.withdraw, t.seller.withdrawOrder, cancelRequest);
      case 'Refund pending':
        return isAdmin ? action(t.seller.finishRefund, t.seller.finishRefundOrder, refundOrder) : null;
      case 'Refund rejected':
        return isAdmin ? action(t.seller.markRepaid, t.seller.markRepaidOrder, settleRefund) : null;
      default:
        return isAdmin ? action(t.seller.refund, t.seller.refundOrder, refundOrder) : action(t.seller.requestRefund, t.seller.requestRefundOrder, requestRefund);
    }
  };
  const storefront = isAdmin ? t.seller.allSellers : dashboard?.storefront ?? '';
  const refundRequests = isAdmin ? dashboard?.orders.filter((order) => order.status === 'Refund requested').length ?? 0 : 0;

  if (!dashboard) {
    if (!user) {
      return <main className="seller-onboarding-shell"><section className="seller-onboarding"><span className="eyebrow">{t.seller.workspace}</span><h1>{t.seller.welcomeTitle}</h1><p>{t.seller.welcomeText}</p><Button appearance="primary" onClick={() => window.location.assign('/login')}>{t.signIn}</Button><Button appearance="secondary" onClick={() => window.location.assign('/create-account')}>{t.createAccount}</Button></section></main>;
    }
    if (profileMissing) {
      return <main className="seller-onboarding-shell"><section className="seller-onboarding">
        <span className="eyebrow">{t.seller.setupEyebrow}</span><h1>{t.seller.setupTitle}</h1><p>{t.seller.setupText}</p>
        {!emailConfirmed ? <EmailCodeStep onVerified={() => setEmailConfirmed(true)} /> : <>
        <p role="status" className="seller-success">{t.seller.codeConfirmed}</p>
        <form className="seller-profile-form" onSubmit={createSellerProfile}>
          <label>{t.seller.storeName}<input required maxLength={100} value={sellerForm.displayName} onChange={(event) => { const displayName = event.target.value; setSellerForm((current) => ({ ...current, displayName, storefrontSlug: storefrontSlugTouched ? current.storefrontSlug : slugify(displayName) })); }} /></label>
          <label>{t.seller.contactName}<input required maxLength={100} autoComplete="name" value={sellerForm.contactName} aria-describedby="contact-name-help" onChange={(event) => setSellerForm({ ...sellerForm, contactName: event.target.value })} /><small id="contact-name-help" className="seller-field-help">{t.seller.contactNameHelp}</small></label>
          <label>{t.seller.storeUrl}<input required minLength={2} maxLength={80} value={sellerForm.storefrontSlug} aria-describedby="storefront-url-help" onChange={(event) => { setStorefrontSlugTouched(true); setSellerForm({ ...sellerForm, storefrontSlug: slugify(event.target.value) }); }} /><small id="storefront-url-help" className="seller-field-help">{t.seller.slugHelp}</small></label>
          <label>{t.seller.about}<textarea maxLength={2000} rows={4} value={sellerForm.bio} onChange={(event) => setSellerForm({ ...sellerForm, bio: event.target.value })} /></label>
          {error && <p role="alert" className="form-error">{error}</p>}
          <Button appearance="primary" type="submit" disabled={profileSaving}>{profileSaving ? t.seller.creatingProfile : t.seller.createProfile}</Button>
        </form></>}
      </section></main>;
    }
    return <main className="page-shell">{error ? <p role="alert">{error}</p> : <PageLoading label={openingStripe ? t.seller.openingStripe : t.seller.loading} />}</main>;
  }

  return (
    <div className="dashboard-layout">
      <aside className="seller-sidebar" aria-label={t.seller.workspace}>
        <span className="eyebrow">{t.seller.studio}</span>
        <Button appearance="subtle" icon={<StoreMicrosoftRegular />} className={view === 'overview' ? 'sidebar-selected' : ''} aria-current={view === 'overview' ? 'page' : undefined} onClick={() => setView('overview')}>{t.seller.overview}</Button>
        <Button appearance="subtle" icon={<BoxRegular />} className={view === 'listings' ? 'sidebar-selected' : ''} aria-current={view === 'listings' ? 'page' : undefined} onClick={() => setView('listings')}>{t.seller.listings}</Button>
        <Button appearance="subtle" icon={<ArrowUpRightRegular />} className={view === 'orders' ? 'sidebar-selected' : ''} aria-current={view === 'orders' ? 'page' : undefined} onClick={() => setView('orders')}>{t.seller.customerOrders}</Button>
        {isAdmin && <Button appearance="subtle" icon={<PeopleRegular />} className={view === 'sellers' ? 'sidebar-selected' : ''} aria-current={view === 'sellers' ? 'page' : undefined} onClick={() => setView('sellers')}>{t.seller.sellers}</Button>}
        <span className="eyebrow sidebar-subhead">{t.seller.account}</span>
        <Button appearance="subtle" icon={<StoreMicrosoftRegular />} className="sidebar-storefront" onClick={() => window.location.assign('/')}>{t.seller.storefront}</Button>
        <div className="seller-sidebar-note"><span className="maker-avatar">{isAdmin ? 'AD' : dashboard.storefront.slice(0, 2).toUpperCase()}</span><span>{storefront}<small>{isAdmin ? t.seller.adminAccount : t.seller.makerAccount}</small></span></div>
      </aside>
      <main className="dashboard-main">
        <div className="section-heading page-title">
          <div>
            <span className="eyebrow">{t.seller.workspace}</span>
            <h1>{view === 'listings' ? t.seller.productListings : view === 'orders' ? t.seller.customerOrders : view === 'sellers' ? t.seller.sellers : storefront}</h1>
          </div>
          {view === 'listings' && !isAdmin && <Button appearance="primary" icon={<AddRegular />} onClick={openCreate}>{t.seller.addProduct}</Button>}
          {view !== 'listings' && <Button appearance="primary" icon={<BoxRegular />} onClick={() => setView('listings')}>{t.seller.manageListings}</Button>}
        </div>

        {error && <p role="alert" className="form-error">{error}</p>}
        {notice && <p role="status" className="seller-success">{notice}</p>}
        {!isAdmin && paymentStatus && (!paymentStatus.ready || paymentStatus.onboardingComplete === false) && <div className="seller-payment-banner"><div><strong>{t.seller.onboarding(t.seller.paymentStatus[paymentStatus.connected ? paymentStatus.status : 'not_started'] ?? paymentStatus.status)}</strong><p>{paymentStatus.requirementsStatus ? t.seller.requirements(t.seller.requirementStatus[paymentStatus.requirementsStatus] ?? paymentStatus.requirementsStatus.replaceAll('_', ' ')) : t.seller.finishOnboarding}</p></div>{!paymentStatus.connected && <label className="seller-country">{t.seller.businessCountry}<select value={country} disabled={openingStripe} onChange={(event) => setCountry(event.target.value as SellerCountry | '')}><option value="" disabled>{t.seller.chooseCountry}</option>{Object.entries(deliveryCountries).map(([code, { name }]) => <option key={code} value={code}>{name[language]}</option>)}</select><small className="seller-field-help">{t.seller.countryFixed}</small></label>}<Button appearance="primary" disabledFocusable={openingStripe} icon={openingStripe ? <span className="page-spinner button-spinner" aria-hidden="true" /> : undefined} onClick={() => void connectSellerPayments()}>{openingStripe ? t.seller.openingStripe : paymentStatus.connected ? t.seller.continueStripe : t.seller.startStripe}</Button><span className="sr-only" role="status">{openingStripe ? t.seller.openingStripe : ''}</span></div>}
        {!isAdmin && paymentStatus?.ready && paymentStatus.onboardingComplete !== false && <p role="status" className="seller-payment-ready">{t.seller.paymentsReady}</p>}

        {refundRequests > 0 && <div className="seller-payment-banner"><strong>{t.seller.waiting(refundRequests)}</strong>{view !== 'orders' && <Button appearance="primary" onClick={() => setView('orders')}>{t.seller.review}</Button>}</div>}

        <div className="metric-grid">
          <div className="metric-card"><Text className="muted">{t.seller.liveProducts}</Text><strong>{products.length}</strong></div>
          <div className="metric-card"><Text className="muted">{t.seller.units}</Text><strong>{products.reduce((total, product) => total + product.inventory, 0)}</strong></div>
          <div className="metric-card"><Text className="muted">{t.seller.openOrders}</Text><strong>{dashboard.openOrders}</strong></div>
        </div>

        {view === 'listings' && (
          <section className="seller-listings" aria-labelledby="listings-heading">
            {editorOpen && (
              <form className="seller-product-editor" onSubmit={submitProduct}>
                <div className="editor-heading">
                  <div><span className="eyebrow">{t.seller.catalogue}</span><h2>{editingId ? t.seller.editProduct : t.seller.addAProduct}</h2></div>
                  <Button appearance="subtle" icon={<DismissRegular />} aria-label={t.seller.closeEditor} type="button" onClick={closeEditor} />
                </div>
                <div className="seller-form-grid">
                  <label>{t.seller.productName}<input required maxLength={200} value={form.name} onChange={(event) => { const name = event.target.value; setForm((current) => ({ ...current, name, slug: productSlugTouched ? current.slug : slugify(name) })); }} /></label>
                  <label>{t.seller.slug}<input required minLength={2} maxLength={80} value={form.slug} aria-describedby="product-slug-help" onChange={(event) => { setProductSlugTouched(true); setForm({ ...form, slug: slugify(event.target.value) }); }} /><small id="product-slug-help" className="seller-field-help">{t.seller.slugHelp}</small></label>
                  <label>{t.seller.category}<input required maxLength={100} value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} /></label>
                  {!hasVariants && <label>{t.seller.priceField(t.currencySymbol[currency])}<input required type="number" min="0" max="1000000" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: Number(event.target.value) })} /></label>}
                  {!hasVariants && <label>{t.seller.inventory}<input required type="number" min="0" max="1000000" step="1" value={form.inventory} onChange={(event) => setForm({ ...form, inventory: Number(event.target.value) })} /></label>}
                  <fieldset className="seller-form-wide seller-pictures" aria-describedby="product-pictures-help">
                    <legend>{t.seller.pictures}</legend>
                    {Array.from({ length: MAX_EXTRA_IMAGES + 1 }, (_, index) => (
                      <label key={index}>{t.seller.pictureUrl(index + 1)}<input type="url" maxLength={2048} placeholder="https://…" value={pictureAt(form, index)} onChange={(event) => setForm(withPicture(form, index, event.target.value))} /></label>
                    ))}
                    <small id="product-pictures-help" className="seller-field-help">{t.seller.picturesHelp}</small>
                  </fieldset>
                  <label className="seller-form-wide">{t.seller.shortDescription}<textarea maxLength={300} rows={2} value={form.shortDescription} aria-describedby="product-short-help" onChange={(event) => setForm({ ...form, shortDescription: event.target.value })} /><small id="product-short-help" className="seller-field-help">{t.seller.shortDescriptionHelp}</small></label>
                  <label className="seller-form-wide">{t.seller.description}<textarea maxLength={5000} rows={6} value={form.description} aria-describedby="product-description-help" onChange={(event) => setForm({ ...form, description: event.target.value })} /><small id="product-description-help" className="seller-field-help">{t.seller.descriptionHelp}</small></label>
                  <VariantEditor rows={optionRows} cells={variantCells} price={form.price} currency={currency} onRows={setOptionRows} onCells={setVariantCells} />
                </div>
                <div className="editor-actions"><Button appearance="secondary" type="button" onClick={closeEditor}>{t.cancel}</Button><Button appearance="primary" type="submit" disabled={saving}>{saving ? t.seller.saving : editingId ? t.seller.save : t.seller.addProduct}</Button></div>
              </form>
            )}

            <div className="section-heading dashboard-orders-heading">
              <div><span className="eyebrow">{t.seller.fromStorefront}</span><h2 id="listings-heading">{t.seller.yourListings}</h2><p className="seller-listings-hint">{t.seller.listingsHint}</p>{!isAdmin && <div className="seller-currency"><label htmlFor="seller-currency">{t.seller.currency}</label><select id="seller-currency" value={currency} disabled={savingCurrency} aria-describedby="seller-currency-help" onChange={(event) => void changeCurrency(event.target.value as Currency)}>{(['usd', 'cad'] as const).map((code) => <option key={code} value={code}>{t.currencyName[code]}</option>)}</select><small id="seller-currency-help">{t.seller.currencyHelp}</small></div>}{!isAdmin && <div className="seller-contact"><ContactNameField id="own" value={dashboard.contactName ?? null} label={t.seller.contactName} visibleLabel help={t.seller.contactNameHelp} save={(name) => api.saveSellerContact(name)} /></div>}</div>
              <Text className="muted">{t.seller.productCount(products.length)}</Text>
            </div>
            <div className="table-scroll"><table role="table" className="data-table seller-products-table">
              <thead role="rowgroup"><tr role="row"><th role="columnheader">{t.seller.product}</th>{isAdmin && <th role="columnheader">{t.seller.storefront}</th>}<th role="columnheader">{t.seller.category}</th><th role="columnheader">{t.seller.price}</th><th role="columnheader">{t.seller.inventory}</th><th role="columnheader">{t.purchases.status}</th><th role="columnheader"><span className="sr-only">{t.seller.actions}</span></th></tr></thead>
              <tbody role="rowgroup">
                {products.map((product) => <tr role="row" key={product.id}>
                  <td role="cell"><button type="button" className="seller-product-cell seller-product-cell-button" onClick={() => openEdit(product)} aria-label={t.seller.editDetailsFor(product.name)}>{product.image ? <img src={product.image} alt="" /> : <span className="seller-product-placeholder" aria-hidden="true">{product.name.slice(0, 2).toUpperCase()}</span>}<div><strong>{product.name}</strong><small>/{product.slug}</small></div></button></td>
                  {isAdmin && <td role="cell" className="seller-storefront-cell" data-label={t.seller.storefront}>{product.seller}</td>}
                  <td role="cell" data-label={t.seller.category}>{product.category}</td>
                  <td role="cell" data-label={t.seller.price}>{product.variants.length && Math.max(...product.variants.map(({ price }) => price)) > product.price ? t.product.from(money(product.price, product.currency)) : money(product.price, product.currency)}</td>
                  <td role="cell" data-label={t.seller.inventory}>{product.inventory}</td>
                  <td role="cell" data-label={t.purchases.status}><Badge appearance="tint" color={product.inventory > 0 ? 'success' : 'warning'}>{product.inventory > 0 ? t.seller.live : t.outOfStock}</Badge></td>
                  <td role="cell"><div className="seller-product-actions"><Button appearance="secondary" size="small" icon={<EditRegular />} aria-label={t.seller.editDetailsFor(product.name)} onClick={() => openEdit(product)}>{t.seller.editDetails}</Button><Button appearance="subtle" size="small" icon={<DeleteRegular />} className="seller-remove-product" aria-label={t.seller.deleteItem(product.name)} disabled={deletingId === product.id} onClick={() => void removeProduct(product)}>{deletingId === product.id ? t.seller.deleting : t.seller.delete}</Button></div></td>
                </tr>)}
                {products.length === 0 && <tr role="row"><td role="cell" colSpan={isAdmin ? 7 : 6} className="no-orders">{t.seller.noProducts}</td></tr>}
              </tbody>
            </table></div>
          </section>
        )}

        {view === 'overview' && (
          <div className="dashboard-bottom seller-overview-callout">
            <div><span className="eyebrow">{t.seller.workspace}</span><h2>{t.seller.calloutTitle}</h2><p>{t.seller.calloutText}</p></div>
            {!isAdmin && <Button appearance="primary" icon={<AddRegular />} onClick={() => { setView('listings'); openCreate(); }}>{t.seller.addProduct}</Button>}
          </div>
        )}

        {view === 'sellers' && isAdmin && (
          <section aria-labelledby="sellers-heading">
            <div className="section-heading dashboard-orders-heading">
              <div><span className="eyebrow">{t.seller.sellersEyebrow}</span><h2 id="sellers-heading">{t.seller.allSellers}</h2>{sellers && <p className="seller-listings-hint">{t.seller.feeHint(percentOf(defaultFeeRate))}</p>}</div>
              {sellers && <Text className="muted">{t.seller.sellerCount(sellers.length)}</Text>}
            </div>
            {!sellers ? !error && <PageLoading label={t.seller.loadingSellers} /> : (
              <div className="table-scroll"><table role="table" className="data-table seller-products-table">
                <thead role="rowgroup"><tr role="row"><th role="columnheader">{t.seller.storefront}</th><th role="columnheader">{t.seller.contactName}</th><th role="columnheader">{t.seller.sellerEmail}</th><th role="columnheader">{t.seller.fee}</th></tr></thead>
                <tbody role="rowgroup">
                  {sellers.map((seller) => <tr role="row" key={seller.id}>
                    {/* The account's own name, when it says more than the storefront and email already do. */}
                    <td role="cell"><div className="admin-seller-name"><strong>{seller.storefront}</strong>{seller.name && seller.name !== seller.storefront && seller.name !== seller.email && <small>{seller.name}</small>}</div></td>
                    <td role="cell" data-label={t.seller.contactName}><ContactNameField id={seller.id} value={seller.contactName} label={t.seller.contactFor(seller.storefront)} save={async (name) => { const next = await api.saveAdminSellerContact(seller.id, name); setSellers((list) => list?.map((item) => (item.id === next.id ? next : item))); return next.contactName; }} /></td>
                    <td role="cell" className="admin-seller-email" data-label={t.seller.sellerEmail}>{seller.email ? <a href={`mailto:${seller.email}`}>{seller.email}</a> : '—'}</td>
                    <td role="cell" data-label={t.seller.fee}><SellerFeeField seller={seller} defaultRate={defaultFeeRate} onSaved={(next) => setSellers((list) => list?.map((item) => (item.id === next.id ? next : item)))} /></td>
                  </tr>)}
                  {sellers.length === 0 && <tr role="row"><td role="cell" colSpan={4} className="no-orders">{t.seller.noSellers}</td></tr>}
                </tbody>
              </table></div>
            )}
          </section>
        )}

        {view === 'orders' && (
          <section>
            <div className="section-heading dashboard-orders-heading"><div><span className="eyebrow">{t.seller.fromStorefront}</span><h2>{t.seller.recentOrders}</h2></div></div>
            <div className="table-scroll"><table role="table" className="data-table">
              <thead role="rowgroup"><tr role="row"><th role="columnheader">{t.purchases.order}</th><th role="columnheader">{t.seller.buyer}</th><th role="columnheader">{t.seller.product}</th><th role="columnheader">{t.purchases.status}</th><th role="columnheader"><span className="sr-only">{t.seller.actions}</span></th></tr></thead>
              <tbody role="rowgroup">
                {dashboard.orders.map((order) => <tr role="row" key={order.id}><td role="cell" data-label={t.purchases.order}>#{order.id}</td><td role="cell" data-label={t.seller.buyer}>{order.buyer}</td><td role="cell" data-label={t.seller.product}>{order.product}{isAdmin && <small className="order-refund-note">{t.seller.soldBy(order.seller, money(order.total, order.currency))}</small>}</td><td role="cell" data-label={t.purchases.status}><Badge color={order.status === 'Delivered' ? 'success' : 'warning'} appearance="tint">{t.status[order.status]}</Badge>{order.status === 'Refunded' && order.refundedTotal != null && <small className="order-refund-note">{t.seller.toBuyer(money(order.refundedTotal, order.currency))}</small>}{order.status === 'Refund requested' && !isAdmin && <small className="order-refund-note">{t.seller.waitingForApproval}</small>}{order.status === 'Refund rejected' && <small className="order-refund-note">{t.seller.bankRejected(money(order.refundedTotal ?? 0, order.currency))} {isAdmin ? t.seller.bankRejectedAdmin : t.seller.bankRejectedSeller}</small>}</td><td role="cell"><div className="seller-product-actions">{refundActions(order)}</div></td></tr>)}
                {dashboard.orders.length === 0 && <tr role="row"><td role="cell" colSpan={5} className="no-orders">{t.seller.noOrders}</td></tr>}
              </tbody>
            </table></div>
          </section>
        )}
      </main>
    </div>
  );
}
