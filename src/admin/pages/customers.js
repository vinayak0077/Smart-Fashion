// @path: src/admin/pages/customers.js
/**
 * Customers list (PLAN_P8-F 011): search (name, email), one "Show" filter, sort, numbered pages (data-table),
 * count cards, alert words beside each customer, and Export CSV. Every row opens the customer details page.
 * Everything goes through adminCustomerService; the database checks customers.view again. This page changes nothing.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminCustomerService } from '../../services/admin-customer-service.js';
import { createDataTable } from '../components/data-table.js';
import { createStatCard } from '../components/stat-card.js';
import { downloadTextFile } from '../lib/download-text.js';
import { accountStatusLabel, CUSTOMER_FILTER_LABELS, CUSTOMER_STATUS_FILTERS, customerAlerts, customerDisplayName } from '../lib/customer-model.js';
import { customersCsv, rupees } from '../lib/customers-csv.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/customers.css';

const DETAILS_URL = '/admin/customer-details.html?id=';
const CARDS = [
  { key: 'all', label: 'All customers', hint: 'Accounts in the shop' },
  { key: 'new_30d', label: 'New in 30 days', hint: 'Recently registered' },
  { key: 'restricted', label: 'Restricted', hint: 'Flagged by staff' },
  { key: 'deletion_requested', label: 'Deletion requests', hint: 'Asked to delete the account' },
];

function money(minor) {
  const text = rupees(minor);
  if (text === '') return '₹0.00';
  const [whole, paise] = text.split('.');
  const negative = whole.startsWith('-');
  return `${negative ? '-' : ''}₹${Number(negative ? whole.slice(1) : whole).toLocaleString('en-IN')}.${paise ?? '00'}`;
}

function dateOnly(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function statusTone(status) {
  if (status === 'active') return 'good';
  if (status === 'disabled') return 'bad';
  if (status === 'restricted') return 'warn';
  return 'neutral';
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Customers' });

  const cards = new Map(CARDS.map((c) => [c.key, createStatCard({ label: c.label, value: '—', hint: c.hint })]));
  const cardRow = h('div', { class: 'a-orders__cards' }, [...cards.values()].map((c) => c.el));

  const table = createDataTable({
    caption: 'Customers',
    searchLabel: 'Search customers',
    searchPlaceholder: 'Name or email',
    rowLabel: (row) => customerDisplayName(row),
    columns: [
      {
        key: 'name',
        label: 'Customer',
        sortable: true,
        render: (row) => {
          const alerts = customerAlerts(row).filter((a) => !/disabled|restricted/i.test(a));
          return h('span', { class: 'a-orders__name' }, [
            h('a', { href: `${DETAILS_URL}${row.id}` }, customerDisplayName(row)),
            alerts.length ? h('span', { class: 'a-customers__alerts' }, alerts.join(' · ')) : null,
          ]);
        },
      },
      { key: 'email', label: 'Email', sortable: true, render: (row) => row.email },
      { key: 'created_at', label: 'Registered', sortable: true, render: (row) => dateOnly(row.created_at) },
      { key: 'account_status', label: 'Status', render: (row) => badge(accountStatusLabel(row.account_status), statusTone(row.account_status)) },
      { key: 'order_count', label: 'Orders', sortable: true, align: 'end', render: (row) => String(row.order_count ?? 0) },
      { key: 'lifetime_value', label: 'Lifetime value', sortable: true, align: 'end', render: (row) => money(row.lifetime_value_minor) },
      { key: 'last_order_at', label: 'Last order', sortable: true, render: (row) => dateOnly(row.last_order_at) || 'No orders' },
    ],
    filters: [{ key: 'status', label: 'Show', type: 'select', options: CUSTOMER_STATUS_FILTERS.map((value) => ({ value, label: CUSTOMER_FILTER_LABELS[value] || value })) }],
    emptyState: { title: 'No customers found', message: 'Customers appear here when they create an account. Try a different search or filter.' },
    fetchPage: async (query) => {
      const filter = query?.filters?.status ?? query?.status ?? query?.filter ?? '';
      const { rows, total, counts } = await adminCustomerService.list({ ...query, filter });
      for (const [key, card] of cards) card.setValue(String(counts?.[key] ?? 0));
      return { rows, total };
    },
  });

  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const state = table.getState();
      const filter = state.filters.status || '';
      const rows = await adminCustomerService.exportRows({ search: state.search, filter, status: filter });
      downloadTextFile(`customers-${new Date().toISOString().slice(0, 10)}.csv`, customersCsv(rows), 'text/csv');
      toast.success(rows.length ? 'The CSV file was downloaded.' : 'The CSV file was downloaded (no customers matched).');
    } catch (error) {
      toast.fromError(error);
    }
    exportBtn.disabled = false;
  });

  const status = h('p', { class: 'a-orders__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Customer accounts. Open one to see their orders, returns and support requests, edit their name or phone, add a staff note, or restrict or disable the account. Passwords are never shown.'),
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
