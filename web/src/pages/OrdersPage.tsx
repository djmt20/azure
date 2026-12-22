import { useEffect, useMemo, useState } from 'react';
import { Badge, Tab, TabList, Text } from '@fluentui/react-components';
import { Link } from 'react-router-dom';
import { api } from '../api/index';
import type { ShopperOrder } from '../api/types';
import { useI18n } from '../i18n';
import { PageLoading } from '../components/PageLoading';

const filters = ['All orders', 'Preparing', 'Shipped', 'Delivered', 'Refunded'] as const;
type OrderFilter = typeof filters[number];

export function OrdersPage() {
  const { t, money, date, errorText } = useI18n();
  const [orders, setOrders] = useState<ShopperOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<OrderFilter>('All orders');
  const [error, setError] = useState('');
  const role = api.getCurrentUser()?.role;
  const sells = role === 'seller' || role === 'admin';
  useEffect(() => {
    let active = true;
    let attempts = 0;
    let refreshTimer: number | undefined;

    const loadOrders = async () => {
      try {
        const loadedOrders = await api.getOrders();
        if (!active) return;
        setOrders(loadedOrders);
        setLoading(false);
        setError('');
        if (loadedOrders.length === 0 && attempts < 10) {
          attempts += 1;
          refreshTimer = window.setTimeout(() => void loadOrders(), 3000);
        }
      } catch (reason) {
        if (!active) return;
        setLoading(false);
        setError(errorText(reason, t.purchases.loadFailed));
        if (attempts < 10) {
          attempts += 1;
          refreshTimer = window.setTimeout(() => void loadOrders(), 3000);
        }
      }
    };

    void loadOrders();
    return () => {
      active = false;
      window.clearTimeout(refreshTimer);
    };
  }, []);
  const visibleOrders = useMemo(
    () => filter === 'All orders' ? orders : orders.filter((order) => order.status === filter),
    [filter, orders],
  );

  return (
    <main className="page-shell">
      <div className="section-heading page-title">
        <div><span className="eyebrow">{t.purchases.eyebrow}</span><h1>{t.purchases.title}</h1></div>
        {!loading && <Text className="muted">{t.purchases.count(orders.length)}</Text>}
      </div>
      <TabList selectedValue={filter} onTabSelect={(_, data) => setFilter(String(data.value) as OrderFilter)} className="order-tabs">
        {filters.map((item) => <Tab key={item} value={item}>{item === 'All orders' ? t.purchases.all : t.status[item]}</Tab>)}
      </TabList>
      {error && <p role="alert" className="form-error">{error}</p>}
      {loading ? <PageLoading label={t.purchases.loading} /> : <div className="table-scroll"><table role="table" className="data-table orders-table">
        <thead role="rowgroup"><tr role="row"><th role="columnheader">{t.purchases.order}</th><th role="columnheader">{t.purchases.date}</th><th role="columnheader">{t.purchases.items}</th><th role="columnheader">{t.purchases.total}</th><th role="columnheader">{t.purchases.status}</th></tr></thead>
        <tbody role="rowgroup">
          {visibleOrders.map((order) => (
            <tr role="row" key={order.id}><td role="cell" data-label={t.purchases.order}><strong>#{order.id}</strong></td><td role="cell" data-label={t.purchases.date}>{date(order.date)}</td><td role="cell" data-label={t.purchases.items}>{order.items}</td><td role="cell" data-label={t.purchases.total}>{money(order.total, order.currency)}{order.status === 'Refunded' && order.refundedTotal != null && <small className="order-refund-note">{t.purchases.refundedWith(money(order.refundedTotal, order.currency))}</small>}</td><td role="cell" data-label={t.purchases.status}><Badge appearance="tint" color={order.status === 'Delivered' ? 'success' : order.status === 'Preparing' ? 'warning' : 'informative'}>{t.status[order.status]}</Badge>{order.status === 'Refund rejected' && <small className="order-refund-note">{t.purchases.rejected}</small>}</td></tr>
          ))}
          {visibleOrders.length === 0 && !(error && orders.length === 0) && <tr role="row"><td role="cell" colSpan={5} className="no-orders">{orders.length === 0 ? t.purchases.none : t.purchases.noneInCategory}{orders.length === 0 && sells && <> {t.purchases.sellerHint} <Link className="text-link" to="/seller/dashboard?view=orders">{t.purchases.sellerLink}</Link></>}</td></tr>}
        </tbody>
      </table></div>}
    </main>
  );
}
