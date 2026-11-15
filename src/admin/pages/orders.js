// @path: src/admin/pages/orders.js
/**
 * Orders list (PLAN_P8-D 011): search (order number, name, email), the 13 filters, sort, numbered pages (data-table),
 * count cards, alerts in words, and Export CSV. Every row opens the order details page.
 * Everything goes through adminOrderService; the database checks orders.view again. This page changes nothing.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminOrderService } from '../../services/admin-order-service.js';
import { createDataTable } from '../components/data-table.js';
import { createStatCard } from '../components/stat-card.js';
import { downloadTextFile } from '../lib/download-text.js';
import { ORDER_FILTERS, orderAlerts, orderStatusLabel, paymentStatusLabel } from '../lib/order-model.js';
import { ordersCsv, rupees } from '../lib/orders-csv.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';

const DETAILS_URL = '/admin/order-details.html?id=';
const CARDS = [
  { key: 'new', label: 'New orders', hint: 'Not opened yet' },
  { key: 'awaiting_confirmation', label: 'Awaiting confirmation', hint: 'Cash on delivery orders to confirm' },
  { key: 'needs_attention', label: 'Needs attention', hint: 'Marked by the system' },
  { key: 'return_requested', label: 'Return requested', hint: 'Open return requests' },
];

function money(minor) {
  const text = rupees(minor);
  if (text === '') return '';
  const [whole, paise] = text.split('.');
  const negative = whole.startsWith('-');
  const digits = negative ? whole.slice(1) : whole;
  return `${negative ? '-' : ''}\u20B9${Number(digits).toLocaleString('en-IN')}.${paise}`;
}

function dateTime(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function orderTone(status) {
  if (status === 'delivered') return 'good';
  if (status === 'cancelled' || status === 'expired') return 'bad';
  if (status === 'pending_payment' || status === 'awaiting_confirmation') return 'warn';
  return 'neutral';
}

function paymentTone(status) {
  if (status === 'paid') return 'good';
  if (status === 'failed') return 'bad';
  if (status === 'unpaid' || status === 'pending') return 'warn';
  return 'neutral';
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Orders' });

  const cards = new Map(CARDS.map((c) => [c.key, createStatCard({ label: c.label, value: '\u2014', hint: c.hint })]));
  const cardRow = h('div', { class: 'a-orders__cards' }, [...cards.values()].map((c) => c.el));

  const table = createDataTable({
    caption: 'Orders',
    searchLabel: 'Search orders',
    searchPlaceholder: 'Order number, name or email',
    rowLabel: (row) => row.order_number,
    columns: [
      {
        key: 'order_number',
        label: 'Order',
        sortable: true,
        render: (row) =>
          h('span', { class: 'a-orders__name' }, [
            h('a', { href: `${DETAILS_URL}${row.id}` }, row.order_number),
            row.is_new ? badge('New', 'info') : null,
          ]),
      },
      {
        key: 'customer',
        label: 'Customer',
        sortable: true,
        render: (row) => h('span', { class: 'a-orders__name' }, [h('span', {}, row.customer_name), h('span', { class: 'a-orders__sub' }, row.contact_email)]),
      },
      { key: 'placed_at', label: 'Placed', sortable: true, render: (row) => dateTime(row.placed_at) },
      { key: 'total', label: 'Total', sortable: true, align: 'end', render: (row) => money(row.total_minor) },
      {
        key: 'payment_status',
        label: 'Payment',
        sortable: true,
        render: (row) =>
          h('span', { class: 'a-orders__name' }, [
            badge(paymentStatusLabel(row.payment_status), paymentTone(row.payment_status)),
            h('span', { class: 'a-orders__sub' }, row.payment_method === 'cod' ? 'Cash on delivery' : 'Online'),
          ]),
      },
      { key: 'order_status', label: 'Order status', sortable: true, render: (row) => badge(orderStatusLabel(row.order_status), orderTone(row.order_status)) },
      {
        key: 'alerts',
        label: 'Alerts',
        render: (row) => {
          const alerts = orderAlerts(row);
          return alerts.length ? h('span', { class: 'a-orders__alerts' }, alerts.map((a) => badge(a, 'bad'))) : null;
        },
      },
    ],
    filters: [{ key: 'filter', label: 'Show', type: 'select', options: ORDER_FILTERS }],
    emptyState: { title: 'No orders found', message: 'Orders appear here as soon as customers place them. Try a different search or filter.' },
    fetchPage: async (query) => {
      const { rows, total, counts } = await adminOrderService.list(query);
      for (const [key, card] of cards) card.setValue(String(counts?.[key] ?? 0));
      return { rows, total };
    },
  });

  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const state = table.getState();
      const rows = await adminOrderService.exportRows({ search: state.search, filter: state.filters.filter });
      downloadTextFile(`orders-${new Date().toISOString().slice(0, 10)}.csv`, ordersCsv(rows), 'text/csv');
      toast.success(rows.length ? 'The CSV file was downloaded.' : 'The CSV file was downloaded (no orders matched).');
    } catch (error) {
      toast.fromError(error);
    }
    exportBtn.disabled = false;
  });

  const status = h('p', { class: 'a-orders__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Every order placed in the shop. Open an order to move it forward, add tracking or leave a note. An order is marked paid only by a verified payment, never by a button.'),
    cardRow,
    h('div', { class: 'a-orders__toolbar' }, [exportBtn]),
    status,
    table.el,
  );
  try {
    await table.reload();
  } catch (error) {
    status.textContent = `${userMessage(error)} Reload the page to try again.`;
  }
}

main();

// END OF FILE
