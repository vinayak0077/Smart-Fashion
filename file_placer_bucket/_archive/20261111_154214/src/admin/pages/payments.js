// @path: src/admin/pages/payments.js
/**
 * Payments (PLAN_P8_payments 011): a financial summary for a chosen date range with plain definitions, count cards, the list
 * (search by order, payment reference or customer; filters; sort; numbered pages), Export CSV, and a drawer with one payment in
 * full (provider answers, refund records, failure information, history) plus the Cash on Delivery actions.
 * Everything goes through adminPaymentService; the database checks payments.view / payments.reconcile again.
 * Payment status comes from the payment provider; this page never sets it. Money is shown in rupees from paise.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminPaymentService } from '../../services/admin-payment-service.js';
import { createDataTable } from '../components/data-table.js';
import { createDateRangePicker } from '../components/date-range-picker.js';
import { createAdminDrawer } from '../components/drawer.js';
import { createPaymentActions } from '../components/payment-actions.js';
import { createStatCard } from '../components/stat-card.js';
import { downloadTextFile } from '../lib/download-text.js';
import { formatRupees } from '../lib/shipping-model.js';
import {
  failureWords,
  formatNet,
  PAYMENT_FILTER_LABELS,
  PAYMENT_FILTERS,
  paymentStatusLabel,
  paymentTone,
  providerLabel,
  refundWords,
  shortRef,
  SUMMARY_DEFINITIONS,
} from '../lib/payment-model.js';
import { paymentsCsv } from '../lib/payments-csv.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/payments.css';

const COUNT_CARDS = [
  { key: 'attention', label: 'Needs attention', hint: 'Failed payments or failed refunds' },
  { key: 'pending', label: 'Waiting', hint: 'Not paid or collected yet' },
  { key: 'paid', label: 'Paid', hint: 'Confirmed or collected' },
  { key: 'failed', label: 'Failed', hint: 'The payment did not go through' },
  { key: 'refunded', label: 'With refunds', hint: 'At least one finished refund' },
];

const SUMMARY_CARDS = [
  { key: 'collected_minor', label: 'Collected', def: 'collected', hint: 'Money received' },
  { key: 'refunded_minor', label: 'Refunded', def: 'refunded', hint: 'Refunds finished' },
  { key: 'net_minor', label: 'Net', def: 'net', hint: 'Collected minus refunded' },
  { key: 'pending_minor', label: 'Still waiting', def: 'pending', hint: 'Not yet paid or collected' },
  { key: 'failed_count', label: 'Failed payments', def: 'failed', hint: 'Count', plain: true },
];

function whenIndia(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

function badge(status) {
  const tone = paymentTone(status);
  const bad = tone === 'bad';
  return h('span', { class: `a-orders__badge a-orders__badge--${bad ? 'warn' : tone}${bad ? ' a-payments__bad' : ''}` }, paymentStatusLabel(status));
}

function detailRow(label, value) {
  return h('div', { class: 'a-payments__detail' }, [h('dt', {}, label), h('dd', {}, value)]);
}

function listBlock(title, items, emptyText) {
  return h('div', { class: 'a-orders__block' }, [
    h('h3', { class: 'a-orders__subheading' }, title),
    items.length ? h('ul', { class: 'a-payments__list' }, items.map((text) => h('li', { class: 'a-payments__item' }, text))) : h('p', { class: 'a-orders__hint' }, emptyText),
  ]);
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Payments' });

  let range = null;
  let table = null;
  let drawer = null;

  const summaryCards = new Map(SUMMARY_CARDS.map((c) => [c.key, createStatCard({ label: c.label, value: '—', hint: c.hint })]));
  const countCards = new Map(COUNT_CARDS.map((c) => [c.key, createStatCard({ label: c.label, value: '—', hint: c.hint })]));
  const summaryNote = h('p', { class: 'a-orders__hint', role: 'status' });
  const definitions = h(
    'dl',
    { class: 'a-payments__defs' },
    SUMMARY_CARDS.map((c) => h('div', { class: 'a-payments__def' }, [h('dt', {}, c.label), h('dd', {}, SUMMARY_DEFINITIONS[c.def] || '')])),
  );

  async function loadSummary() {
    summaryNote.textContent = 'Loading the summary...';
    try {
      const data = await adminPaymentService.summary({ from: range?.from || null, to: range?.to || null });
      for (const c of SUMMARY_CARDS) {
        const value = data?.[c.key];
        summaryCards.get(c.key).setValue(c.plain ? String(Number(value) || 0) : formatNet(Number.isInteger(Number(value)) ? Number(value) : 0));
      }
      summaryNote.textContent = range ? `Dates: ${range.from} to ${range.to} (India time). Definitions are listed below the numbers.` : '';
    } catch (error) {
      summaryNote.textContent = `${userMessage(error)} The summary could not be loaded.`;
    }
  }

  const picker = createDateRangePicker({
    preset: 'last_30_days',
    label: 'Date range',
    onChange: async ({ range: next }) => {
      range = next;
      await loadSummary();
      if (table) await table.reload().catch((error) => toast.fromError(error));
    },
  });
  range = picker.getValue().range;

  function ensureDrawer() {
    if (!drawer) drawer = createAdminDrawer({ title: 'Payment' });
    if (!drawer.el.isConnected) document.body.append(drawer.el);
    return drawer;
  }

  async function openPayment(id) {
    let data = null;
    try {
      data = await adminPaymentService.get(id);
    } catch (error) {
      toast.fromError(error);
      return;
    }
    const p = data?.payment;
    if (!p) {
      toast.error('This payment could not be found. Reload the page.');
      return;
    }
    const order = data.order || {};
    const failure = failureWords(p);
    const details = h('dl', { class: 'a-payments__details' }, [
      detailRow('Order', order.order_number || ''),
      detailRow('Customer', order.customer_name || ''),
      detailRow('Provider', providerLabel(p.provider) + (p.method ? ` (${p.method})` : '')),
      detailRow('Amount', `${formatRupees(p.amount_minor)} ${p.currency || ''}`.trim()),
      detailRow('Payment status', badge(p.status)),
      detailRow('Order payment status', order.payment_status ? paymentStatusLabel(order.payment_status) : ''),
      detailRow('Refunds', refundWords(p)),
      p.provider === 'cod' ? null : detailRow('Provider confirmed', p.signature_verified ? 'Yes (signature checked by the server)' : 'Not confirmed'),
      p.provider_order_id ? detailRow('Provider order reference', p.provider_order_id) : null,
      p.provider_payment_id ? detailRow('Provider payment reference', p.provider_payment_id) : null,
      detailRow('Created (India time)', whenIndia(p.created_at)),
      detailRow('Paid or collected (India time)', whenIndia(p.paid_at)),
      p.reconciled_at ? detailRow('Reconciled (India time)', whenIndia(p.reconciled_at)) : null,
    ]);

    const attempts = (data.attempts || []).map((a) => `${providerLabel(a.provider)}: ${paymentStatusLabel(a.status)}, ${formatRupees(a.amount_minor)}, ${whenIndia(a.created_at)}`);
    const events = (data.events || []).map((e) => `${whenIndia(e.received_at)}: ${e.event_type} (${e.processing_status}${e.signature_valid ? '' : ', signature NOT valid'})${e.processing_note ? `. ${e.processing_note}` : ''}`);
    const refunds = (data.refunds || []).map((r) => `${formatRupees(r.amount_minor)}: ${r.status}${r.reason ? `, ${r.reason}` : ''}${r.failure_reason ? `, failed: ${r.failure_reason}` : ''}${r.provider_refund_id ? `, ref ${shortRef(r.provider_refund_id)}` : ''}, ${whenIndia(r.processed_at || r.created_at)}`);
    const history = (data.history || []).map((x) => `${whenIndia(x.created_at)}: ${x.event_type === 'payment_note' ? 'Note' : x.event_type === 'cod_collected' ? 'Cash collected' : 'Cash not collected'}. ${x.note || ''}${x.reference ? ` (ref ${x.reference})` : ''}`);

    const body = h('div', { class: 'a-payments__drawer' }, [
      details,
      failure ? h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Why it failed'), h('p', { class: 'a-payments__text' }, failure)]) : null,
      listBlock('Refund records', refunds, 'No refunds for this payment. Refunds are made from the Returns page.'),
      listBlock('Provider messages (webhooks)', events, 'No provider messages are stored for this payment.'),
      listBlock('Other payment attempts for this order', attempts, 'No other attempts.'),
      listBlock('Staff history', history, 'No staff notes or reconciliation yet.'),
      createPaymentActions({
        payment: p,
        order,
        onChanged: async () => {
          if (drawer) drawer.close();
          await Promise.all([table.reload(), loadSummary()]);
        },
      }).el,
    ]);
    const close = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Close');
    const d = ensureDrawer();
    d.setTitle(`Payment for ${order.order_number || 'order'}`);
    d.setBody(body);
    d.setActions([close]);
    close.addEventListener('click', () => d.close());
    d.open();
  }

  table = createDataTable({
    caption: 'Payments',
    searchLabel: 'Search payments',
    searchPlaceholder: 'Order, payment reference or customer',
    rowLabel: (row) => row.order_number || '',
    columns: [
      {
        key: 'order_number',
        label: 'Order',
        sortable: true,
        render: (row) => {
          const open = h('button', { type: 'button', class: 'a-payments__open' }, row.order_number || 'Open');
          open.addEventListener('click', () => openPayment(row.id));
          return open;
        },
      },
      { key: 'customer_name', label: 'Customer', render: (row) => row.customer_name || '' },
      {
        key: 'provider',
        label: 'Provider',
        render: (row) => h('span', {}, [providerLabel(row.provider), row.provider_payment_id ? h('span', { class: 'a-payments__sub' }, shortRef(row.provider_payment_id)) : null]),
      },
      { key: 'amount_minor', label: 'Amount', sortable: true, render: (row) => formatRupees(row.amount_minor) },
      {
        key: 'status',
        label: 'Status',
        sortable: true,
        render: (row) => {
          const failure = failureWords(row);
          return h('span', {}, [
            badge(row.status),
            Number(row.refunded_minor) > 0 || Number(row.refund_open_minor) > 0 ? h('span', { class: 'a-payments__sub' }, refundWords(row) + (Number(row.refund_open_minor) > 0 ? `; ${formatRupees(row.refund_open_minor)} refund in progress` : '')) : null,
            failure ? h('span', { class: 'a-payments__sub' }, failure) : null,
            row.needs_attention ? h('span', { class: 'a-payments__flag' }, 'Needs attention') : null,
          ]);
        },
      },
      { key: 'created_at', label: 'Created', sortable: true, render: (row) => whenIndia(row.created_at) },
      {
        key: 'actions',
        label: 'Actions',
        render: (row) => {
          const open = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Open');
          open.addEventListener('click', () => openPayment(row.id));
          return open;
        },
      },
    ],
    filters: [{ key: 'status', label: 'Show', type: 'select', options: PAYMENT_FILTERS.map((value) => ({ value, label: PAYMENT_FILTER_LABELS[value] || value })) }],
    emptyState: { title: 'No payments found', message: 'Try a different search, filter or date range.' },
    fetchPage: async (query) => {
      const { rows, total, counts } = await adminPaymentService.list({ ...query, from: range?.from || null, to: range?.to || null });
      for (const [key, card] of countCards) card.setValue(typeof counts?.[key] === 'number' ? String(counts[key]) : '—');
      return { rows, total };
    },
  });

  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const state = table.getState();
      const rows = await adminPaymentService.exportRows({ search: state.search, filters: state.filters, sortBy: state.sortBy, sortDir: state.sortDir, from: range?.from || null, to: range?.to || null });
      downloadTextFile(`payments-${range?.from || 'all'}-to-${range?.to || 'all'}.csv`, paymentsCsv(rows), 'text/csv');
      toast.success(rows.length ? 'The CSV file was downloaded.' : 'The CSV file was downloaded (no payments matched).');
    } catch (error) {
      toast.fromError(error);
    }
    exportBtn.disabled = false;
  });

  const status = h('p', { class: 'a-orders__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Every payment, in rupees. Online payment status comes only from the payment provider and cannot be changed here. Staff can reconcile Cash on Delivery once the order has shipped, and add private notes while investigating a failed payment.'),
    picker.el,
    h('div', { class: 'a-payments__summary' }, [h('h2', { class: 'a-orders__subheading' }, 'Financial summary'), h('div', { class: 'a-orders__cards' }, [...summaryCards.values()].map((c) => c.el)), summaryNote, definitions]),
    h('div', { class: 'a-orders__cards' }, [...countCards.values()].map((c) => c.el)),
    h('div', { class: 'a-orders__toolbar' }, [exportBtn]),
    status,
    table.el,
  );
  try {
    await Promise.all([loadSummary(), table.reload()]);
  } catch (error) {
    status.textContent = `${userMessage(error)} Reload the page to try again.`;
  }
}

main();

// END OF FILE
