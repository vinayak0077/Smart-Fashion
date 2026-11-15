// @path: src/admin/pages/requests.js
/**
 * Requests list (PLAN_P8_support 012): the support inbox. Search (number, name, email, subject), two filters (Show, Category),
 * sort, numbered pages (data-table), count cards, alert words beside each request, and Export CSV.
 * Every row opens the request details page. Everything goes through adminSupportService; the database checks support.view again.
 * This page changes nothing.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminSupportService } from '../../services/admin-support-service.js';
import { createDataTable } from '../components/data-table.js';
import { createStatCard } from '../components/stat-card.js';
import { downloadTextFile } from '../lib/download-text.js';
import {
  categoryLabel,
  priorityLabel,
  requestAlerts,
  requestDisplayName,
  SUPPORT_CATEGORIES,
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_FILTER_LABELS,
  SUPPORT_STATUS_FILTERS,
  supportStatusLabel,
} from '../lib/support-model.js';
import { supportCsv } from '../lib/support-csv.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/requests.css';

const DETAILS_URL = '/admin/request-details.html?id=';
const CARDS = [
  { key: 'unresolved', label: 'Needs work', hint: 'Not resolved or closed' },
  { key: 'pending_staff', label: 'Waiting for staff', hint: 'The customer wrote last' },
  { key: 'unassigned', label: 'Not assigned', hint: 'Nobody is handling these' },
  { key: 'mine', label: 'Assigned to me', hint: 'Your requests' },
];

function dateOnly(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function statusTone(status) {
  if (status === 'resolved') return 'good';
  if (status === 'closed') return 'neutral';
  if (status === 'pending_staff') return 'bad';
  return 'warn';
}

function priorityTone(priority) {
  if (priority === 'high') return 'bad';
  if (priority === 'low') return 'neutral';
  return 'warn';
}

function rowId(row) {
  return row.id ?? row.request_id;
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Requests' });

  const cards = new Map(CARDS.map((c) => [c.key, createStatCard({ label: c.label, value: '—', hint: c.hint })]));
  const cardRow = h('div', { class: 'a-orders__cards' }, [...cards.values()].map((c) => c.el));

  const table = createDataTable({
    caption: 'Support requests',
    searchLabel: 'Search requests',
    searchPlaceholder: 'Number, name, email or subject',
    rowLabel: (row) => `${row.ticket_number || ''} ${row.subject || ''}`.trim(),
    columns: [
      { key: 'ticket_number', label: 'Request', sortable: true, render: (row) => h('a', { href: `${DETAILS_URL}${rowId(row)}` }, row.ticket_number || 'Open') },
      {
        key: 'name',
        label: 'From',
        sortable: true,
        render: (row) => {
          const alerts = requestAlerts(row);
          return h('span', { class: 'a-orders__name' }, [
            h('span', {}, requestDisplayName(row)),
            alerts.length ? h('span', { class: 'a-requests__alerts' }, alerts.join(' · ')) : null,
          ]);
        },
      },
      { key: 'subject', label: 'Subject', render: (row) => row.subject || '' },
      { key: 'category', label: 'Category', sortable: true, render: (row) => categoryLabel(row.category) },
      { key: 'status', label: 'Status', sortable: true, render: (row) => badge(supportStatusLabel(row.status), statusTone(row.status)) },
      { key: 'priority', label: 'Priority', sortable: true, render: (row) => badge(priorityLabel(row.priority), priorityTone(row.priority)) },
      { key: 'assignee_name', label: 'Assigned to', render: (row) => row.assignee_name || 'Not assigned' },
      { key: 'last_message_at', label: 'Last message', sortable: true, render: (row) => dateOnly(row.last_message_at) },
    ],
    filters: [
      { key: 'status', label: 'Show', type: 'select', options: SUPPORT_STATUS_FILTERS.map((value) => ({ value, label: SUPPORT_FILTER_LABELS[value] || value })) },
      { key: 'category', label: 'Category', type: 'select', options: SUPPORT_CATEGORIES.map((value) => ({ value, label: SUPPORT_CATEGORY_LABELS[value] || value })) },
    ],
    emptyState: { title: 'No requests found', message: 'Requests appear here when a customer or guest uses the contact form. Try a different search or filter.' },
    fetchPage: async (query) => {
      const { rows, total, counts } = await adminSupportService.list(query);
      for (const [key, card] of cards) card.setValue(typeof counts?.[key] === 'number' ? String(counts[key]) : '—');
      return { rows, total };
    },
  });

  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const state = table.getState();
      const rows = await adminSupportService.exportRows({ search: state.search, filters: state.filters, sortBy: state.sortBy, sortDir: state.sortDir });
      downloadTextFile(`requests-${new Date().toISOString().slice(0, 10)}.csv`, supportCsv(rows), 'text/csv');
      toast.success(rows.length ? 'The CSV file was downloaded.' : 'The CSV file was downloaded (no requests matched).');
    } catch (error) {
      toast.fromError(error);
    }
    exportBtn.disabled = false;
  });

  const status = h('p', { class: 'a-orders__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Questions and problems sent by customers and guests. Open a request to read it, assign it, change its priority or status, add a private note, or reply by email.'),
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
