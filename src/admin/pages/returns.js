// @path: src/admin/pages/returns.js
/**
 * Returns list (PLAN_P8-E 011): search (order number, name, email), status and type filters, sort, numbered pages
 * (data-table), count cards, a "refund in progress" flag in words, and Export CSV. Every row opens the return details page.
 * Everything goes through adminReturnService; the database checks returns.view again. This page changes nothing.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminReturnService } from '../../services/admin-return-service.js';
import { createDataTable } from '../components/data-table.js';
import { createStatCard } from '../components/stat-card.js';
import { downloadTextFile } from '../lib/download-text.js';
import { REQUEST_TYPE_FILTERS, RETURN_STATUS_FILTERS, requestTypeLabel, returnStatusLabel } from '../lib/return-model.js';
import { returnsCsv, rupees } from '../lib/returns-csv.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/returns.css';

const DETAILS_URL = '/admin/return-details.html?id=';
const CARDS = [
  { key: 'open', label: 'Open requests', hint: 'Still need staff work' },
  { key: 'submitted', label: 'Submitted', hint: 'Not reviewed yet' },
  { key: 'item_received', label: 'Item received', hint: 'Waiting for a refund or closing' },
  { key: 'refund_processing', label: 'Refund processing', hint: 'Money is on its way' },
];

function money(minor) {
  const text = rupees(minor);
  if (text === '') return '';
  const [whole, paise] = text.split('.');
  const negative = whole.startsWith('-');
  return `${negative ? '-' : ''}₹${Number(negative ? whole.slice(1) : whole).toLocaleString('en-IN')}.${paise}`;
}

function dateTime(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

function words(value) {
  const text = String(value ?? '').replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function statusTone(status) {
  if (status === 'refunded' || status === 'approved' || status === 'item_received') return 'good';
  if (status === 'rejected') return 'bad';
  if (status === 'submitted' || status === 'under_review' || status === 'refund_processing') return 'warn';
  return 'neutral';
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Returns' });

  const cards = new Map(CARDS.map((c) => [c.key, createStatCard({ label: c.label, value: '—', hint: c.hint })]));
  const cardRow = h('div', { class: 'a-orders__cards' }, [...cards.values()].map((c) => c.el));

  const table = createDataTable({
    caption: 'Return requests',
    searchLabel: 'Search returns',
    searchPlaceholder: 'Order number, name or email',
    rowLabel: (row) => row.order_number,
    columns: [
      {
        key: 'order_number',
        label: 'Order',
        sortable: true,
        render: (row) => h('span', { class: 'a-orders__name' }, [h('a', { href: `${DETAILS_URL}${row.id}` }, row.order_number)]),
      },
      {
        key: 'customer',
        label: 'Customer',
        sortable: true,
        render: (row) => h('span', { class: 'a-orders__name' }, [h('span', {}, row.customer_name), h('span', { class: 'a-orders__sub' }, row.contact_email)]),
      },
      { key: 'created_at', label: 'Requested', sortable: true, render: (row) => dateTime(row.created_at) },
      { key: 'request_type', label: 'Type', sortable: true, render: (row) => requestTypeLabel(row.request_type) },
      {
        key: 'status',
        label: 'Status',
        sortable: true,
        render: (row) =>
          h('span', { class: 'a-orders__name' }, [
            badge(returnStatusLabel(row.status), statusTone(row.status)),
            row.has_pending_refund ? badge('Refund in progress', 'warn') : null,
          ]),
      },
      {
        key: 'reason_code',
        label: 'Reason',
        render: (row) => h('span', { class: 'a-orders__name' }, [h('span', {}, words(row.reason_code)), h('span', { class: 'a-orders__sub' }, `${row.item_count ?? 0} item${row.item_count === 1 ? '' : 's'}`)]),
      },
      { key: 'requested_amount_minor', label: 'Requested', align: 'end', render: (row) => money(row.requested_amount_minor) },
      { key: 'approved_amount_minor', label: 'Approved', align: 'end', render: (row) => money(row.approved_amount_minor) },
    ],
    filters: [
      { key: 'status', label: 'Status', type: 'select', options: RETURN_STATUS_FILTERS },
      { key: 'type', label: 'Type', type: 'select', options: REQUEST_TYPE_FILTERS },
    ],
    emptyState: { title: 'No return requests found', message: 'Requests appear here when customers ask to cancel, return or get a refund. Try a different search or filter.' },
    fetchPage: async (query) => {
      const { rows, total, counts } = await adminReturnService.list(query);
      for (const [key, card] of cards) card.setValue(String(counts?.[key] ?? 0));
      return { rows, total };
    },
  });

  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const state = table.getState();
      const rows = await adminReturnService.exportRows({ search: state.search, status: state.filters.status, type: state.filters.type });
      downloadTextFile(`returns-${new Date().toISOString().slice(0, 10)}.csv`, returnsCsv(rows), 'text/csv');
      toast.success(rows.length ? 'The CSV file was downloaded.' : 'The CSV file was downloaded (no requests matched).');
    } catch (error) {
      toast.fromError(error);
    }
    exportBtn.disabled = false;
  });

  const status = h('p', { class: 'a-orders__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Cancellation, return and refund requests. Open one to review it, mark a returned item as received, or refund the customer. A refund is only ever made by the payment provider, never by a button that just changes a status.'),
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
