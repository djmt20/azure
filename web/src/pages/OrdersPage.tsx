import { useEffect, useMemo, useState } from 'react';
import { Badge, Tab, TabList, Text } from '@fluentui/react-components';
import { Link } from 'react-router-dom';
import { api } from '../api/index';
import type { ShopperOrder } from '../api/types';

const filters = ['All orders', 'Preparing', 'Shipped', 'Delivered', 'Refunded'] as const;
type OrderFilter = typeof filters[number];

export function OrdersPage() {
  const [orders, setOrders] = useState<ShopperOrder[]>([]);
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
        setError('');
        if (loadedOrders.length === 0 && attempts < 10) {
          attempts += 1;
          refreshTimer = window.setTimeout(() => void loadOrders(), 3000);
        }
      } catch (reason) {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : 'Your orders could not be loaded.');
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
        <div><span className="eyebrow">Your handmade finds</span><h1>My purchases</h1></div>
        <Text className="muted">{orders.length} orders</Text>
      </div>
      <TabList selectedValue={filter} onTabSelect={(_, data) => setFilter(String(data.value) as OrderFilter)} className="order-tabs">
        {filters.map((item) => <Tab key={item} value={item}>{item}</Tab>)}
      </TabList>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="table-scroll"><table role="table" className="data-table orders-table">
        <thead role="rowgroup"><tr role="row"><th role="columnheader">Order</th><th role="columnheader">Date</th><th role="columnheader">Items</th><th role="columnheader">Total</th><th role="columnheader">Status</th></tr></thead>
        <tbody role="rowgroup">
          {visibleOrders.map((order) => (
            <tr role="row" key={order.id}><td role="cell" data-label="Order"><strong>#{order.id}</strong></td><td role="cell" data-label="Date">{order.date}</td><td role="cell" data-label="Items">{order.items}</td><td role="cell" data-label="Total">${order.total.toFixed(2)}{order.status === 'Refunded' && order.refundedTotal != null && <small className="order-refund-note">${order.refundedTotal.toFixed(2)} refunded with shipping and tax</small>}</td><td role="cell" data-label="Status"><Badge appearance="tint" color={order.status === 'Delivered' ? 'success' : order.status === 'Preparing' ? 'warning' : 'informative'}>{order.status}</Badge>{order.status === 'Refund rejected' && <small className="order-refund-note">Your bank rejected it. The marketplace needs to repay you another way.</small>}</td></tr>
          ))}
          {visibleOrders.length === 0 && <tr role="row"><td role="cell" colSpan={5} className="no-orders">{orders.length === 0 ? 'You haven’t bought anything yet.' : 'No purchases in this category just yet.'}{orders.length === 0 && sells && <> Looking for orders from your customers? <Link className="text-link" to="/seller/dashboard?view=orders">See customer orders</Link></>}</td></tr>}
        </tbody>
      </table></div>
    </main>
  );
}
