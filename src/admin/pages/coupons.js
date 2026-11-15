// @path: src/admin/pages/coupons.js
/**
 * Coupons list (PLAN_P8_coupons 011): search (code, note), the Show filter (state), sort, numbered pages (data-table),
 * count cards, Export CSV, and a drawer to create or edit a coupon with a live plain-words summary.
 * Everything goes through adminCouponService; the database checks coupons.manage again and decides the real discount.
 * A coupon that has been used can be switched off but never deleted, and keeps its code.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminCouponService } from '../../services/admin-coupon-service.js';
import { createDataTable } from '../components/data-table.js';
import { createAdminDrawer } from '../components/drawer.js';
import { confirmAction } from '../components/confirm-dialog.js';
import { createCouponForm } from '../components/coupon-form.js';
import { createStatCard } from '../components/stat-card.js';
import { canChangeCode, canDelete, COUPON_FILTER_LABELS, COUPON_FILTERS, couponState, couponStateLabel, usageWords } from '../lib/coupon-model.js';
import { couponsCsv } from '../lib/coupons-csv.js';
import { downloadTextFile } from '../lib/download-text.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/coupons.css';

const CARDS = [
  { key: 'active', label: 'Active', hint: 'Working now' },
  { key: 'scheduled', label: 'Scheduled', hint: 'Starts later' },
  { key: 'expired', label: 'Expired', hint: 'The end date has passed' },
  { key: 'disabled', label: 'Switched off', hint: 'Turned off by staff' },
];

const REDEMPTION_WORDS = { pending: 'Order not finished yet', redeemed: 'Used', released: 'Released (order cancelled or expired)' };

function money(minor) {
  const n = Number(minor);
  if (!Number.isFinite(n)) return '';
  return `Rs ${(n / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function dateOnly(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function stateTone(state) {
  if (state === 'active') return 'good';
  if (state === 'scheduled' || state === 'used_up') return 'warn';
  return 'neutral';
}

function discountText(row) {
  if (row.type === 'percent') return `${Number(row.percent)}% off`;
  return `${money(row.amount_minor)} off`;
}

function usagePanel(data) {
  const coupon = data.coupon || {};
  const usage = data.usage || {};
  const recent = Array.isArray(data.recent) ? data.recent : [];
  const block = h('div', { class: 'a-orders__block' }, [
    h('h3', { class: 'a-orders__subheading' }, 'Usage'),
    h('p', { class: 'a-orders__hint' }, `${usageWords(coupon.used_count, coupon.usage_limit)}. Discount given on finished orders: ${money(usage.discount_redeemed_minor || 0)}.`),
  ]);
  if (recent.length === 0) {
    block.append(h('p', { class: 'a-orders__hint' }, 'Nobody has used this coupon yet.'));
    return block;
  }
  block.append(
    h(
      'ul',
      { class: 'a-coupons__usage' },
      recent.map((r) => h('li', {}, `${r.order_number || 'Order'} · ${REDEMPTION_WORDS[r.status] || r.status} · ${money(r.discount_minor)} · ${dateOnly(r.created_at)}`)),
    ),
  );
  return block;
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Coupons' });

  const cards = new Map(CARDS.map((c) => [c.key, createStatCard({ label: c.label, value: '—', hint: c.hint })]));
  const cardRow = h('div', { class: 'a-orders__cards' }, [...cards.values()].map((c) => c.el));

  let table = null;
  let drawer = null;

  function ensureDrawer() {
    if (!drawer) drawer = createAdminDrawer({ title: 'Coupon' });
    if (!drawer.el.isConnected) document.body.append(drawer.el);
    return drawer;
  }

  async function openEditor(id) {
    let data = null;
    if (id) {
      try {
        data = await adminCouponService.get(id);
      } catch (error) {
        toast.fromError(error);
        return;
      }
    }
    const coupon = data?.coupon || null;
    const form = createCouponForm({ initial: coupon, codeLocked: coupon ? !canChangeCode(coupon) : false });
    const message = h('p', { class: 'a-orders__message', role: 'alert' });
    message.hidden = true;
    const cancel = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Cancel');
    const save = h('button', { type: 'button', class: 'c-button c-button--primary' }, coupon ? 'Save changes' : 'Create coupon');
    const d = ensureDrawer();
    d.setTitle(coupon ? `Edit ${coupon.code}` : 'New coupon');
    d.setBody(h('div', { class: 'a-coupons__drawer' }, [message, form.el, coupon ? usagePanel(data) : null]));
    d.setActions([cancel, save]);

    cancel.addEventListener('click', () => d.close());
    save.addEventListener('click', async () => {
      message.hidden = true;
      save.disabled = true;
      try {
        const result = await adminCouponService.save({
          id: coupon?.id || null,
          expectedVersion: coupon ? coupon.version : null,
          form: form.getForm(),
        });
        d.close();
        toast.success(result?.created ? 'Coupon created.' : 'Coupon saved.');
        await table.reload();
      } catch (error) {
        const matched = form.setErrors(error?.details?.errors);
        message.textContent = matched ? 'Please fix the fields marked in the form.' : userMessage(error);
        message.hidden = false;
      }
      save.disabled = false;
    });
    d.open();
  }

  async function toggleActive(row, button) {
    const turnOn = row.is_active === false;
    button.disabled = true;
    try {
      await adminCouponService.setActive({ id: row.id, active: turnOn, expectedVersion: Number.isInteger(row.version) ? row.version : null });
      toast.success(turnOn ? 'Coupon switched on.' : 'Coupon switched off.');
      await table.reload();
    } catch (error) {
      toast.fromError(error);
      button.disabled = false;
    }
  }

  function askDelete(row) {
    confirmAction({
      title: 'Delete coupon',
      message: `Delete the coupon ${row.code}? This cannot be undone. Only coupons nobody has used can be deleted.`,
      confirmLabel: 'Delete coupon',
      danger: true,
      onConfirm: () => adminCouponService.remove(row.id),
    }).then(async (result) => {
      if (!result.confirmed) return;
      toast.success('Coupon deleted.');
      await table.reload();
    });
  }

  table = createDataTable({
    caption: 'Coupons',
    searchLabel: 'Search coupons',
    searchPlaceholder: 'Code or note',
    rowLabel: (row) => row.code || '',
    columns: [
      {
        key: 'code',
        label: 'Code',
        sortable: true,
        render: (row) => {
          const open = h('button', { type: 'button', class: 'a-coupons__code' }, row.code || 'Open');
          open.addEventListener('click', () => openEditor(row.id));
          return h('span', {}, [open, row.description ? h('span', { class: 'a-coupons__sub' }, row.description) : null]);
        },
      },
      { key: 'discount', label: 'Discount', render: (row) => discountText(row) },
      { key: 'state', label: 'State', render: (row) => badge(couponStateLabel(row.state || couponState(row)), stateTone(row.state || couponState(row))) },
      { key: 'used_count', label: 'Used', sortable: true, render: (row) => usageWords(row.used_count, row.usage_limit) },
      { key: 'starts_at', label: 'Starts', sortable: true, render: (row) => dateOnly(row.starts_at) || 'Right away' },
      { key: 'ends_at', label: 'Ends', sortable: true, render: (row) => dateOnly(row.ends_at) || 'No end date' },
      {
        key: 'actions',
        label: 'Actions',
        render: (row) => {
          const edit = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Edit');
          edit.addEventListener('click', () => openEditor(row.id));
          const toggle = h('button', { type: 'button', class: 'c-button c-button--secondary' }, row.is_active === false ? 'Switch on' : 'Switch off');
          toggle.addEventListener('click', () => toggleActive(row, toggle));
          const items = [edit, toggle];
          if (canDelete(row)) {
            const del = h('button', { type: 'button', class: 'c-button c-button--danger' }, 'Delete');
            del.addEventListener('click', () => askDelete(row));
            items.push(del);
          }
          return h('span', { class: 'a-coupons__row-actions' }, items);
        },
      },
    ],
    filters: [{ key: 'status', label: 'Show', type: 'select', options: COUPON_FILTERS.map((value) => ({ value, label: COUPON_FILTER_LABELS[value] || value })) }],
    emptyState: { title: 'No coupons found', message: 'Press New coupon to make one, or try a different search or filter.' },
    fetchPage: async (query) => {
      const { rows, total, counts } = await adminCouponService.list(query);
      for (const [key, card] of cards) card.setValue(typeof counts?.[key] === 'number' ? String(counts[key]) : '—');
      return { rows, total };
    },
  });

  const newBtn = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'New coupon');
  newBtn.addEventListener('click', () => openEditor(null));
  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const state = table.getState();
      const rows = await adminCouponService.exportRows({ search: state.search, filters: state.filters, sortBy: state.sortBy, sortDir: state.sortDir });
      downloadTextFile(`coupons-${new Date().toISOString().slice(0, 10)}.csv`, couponsCsv(rows), 'text/csv');
      toast.success(rows.length ? 'The CSV file was downloaded.' : 'The CSV file was downloaded (no coupons matched).');
    } catch (error) {
      toast.fromError(error);
    }
    exportBtn.disabled = false;
  });

  const status = h('p', { class: 'a-orders__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Discount codes for your customers. The browser only shows a preview: the real discount is always worked out by the server when a customer checks out. A coupon that has been used can be switched off but never deleted.'),
    cardRow,
    h('div', { class: 'a-orders__toolbar' }, [newBtn, exportBtn]),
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
