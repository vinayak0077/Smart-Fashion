// @path: src/admin/pages/products.js
/**
 * Products list (PLAN_P8-B 018): search, status and category filters, sort, numbered pages (data-table), bulk actions with a
 * preview of what will change, export CSV, import CSV (drawer), and per-row duplicate / archive / restore / delete.
 * Everything goes through adminProductService; the database repeats every rule. People without catalog.manage see the
 * list but no buttons that change anything. Product create and edit are separate pages (product-create.html, product-edit.html).
 */
import { createFormField } from '../../components/form-field.js';
import { confirmDialog, openModal } from '../../components/modal.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { AppError, userMessage } from '../../core/errors.js';
import { adminProductService } from '../../services/admin-product-service.js';
import { createDataTable } from '../components/data-table.js';
import { createProductImport } from '../components/product-import.js';
import { downloadTextFile } from '../lib/download-text.js';
import { BULK_ACTIONS, planBulk, validateBulk } from '../lib/product-bulk.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/products.css';

const STATE_LABELS = { draft: 'Draft', scheduled: 'Scheduled', live: 'Live', archived: 'Archived' };
const STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'published', label: 'Published' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'archived', label: 'Archived' },
];
const EDIT_URL = '/admin/product-edit.html?id=';
const CREATE_URL = '/admin/product-create.html';

function money(minor) {
  if (!Number.isInteger(minor)) return '';
  return `\u20B9${Math.floor(minor / 100).toLocaleString('en-IN')}.${String(minor % 100).padStart(2, '0')}`;
}

function dateText(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const canManage = (ctx.who?.permissions ?? []).includes('catalog.manage');
  const layout = mountAdminLayout({ ctx, title: 'Products' });

  let categories = [];
  try {
    categories = (await adminProductService.getReference()).categories;
  } catch {
    // the list still works without the category choices
  }
  const byId = new Map(categories.map((c) => [c.id, c]));
  const categoryOptions = categories.map((c) => ({
    value: c.id,
    label: c.parent_id && byId.get(c.parent_id) ? `${byId.get(c.parent_id).name} / ${c.name}` : c.name,
  }));

  /** Runs one action, shows a message, reloads the list. Errors become a toast. */
  async function act(job, message) {
    try {
      await job();
      toast.success(message);
      await table.reload();
    } catch (error) {
      toast.fromError(error);
    }
  }

  // ---------- bulk actions ----------
  function askParams(key, count) {
    const fields = {};
    if (key === 'change_category') {
      fields.category_id = createFormField({ label: 'New category', name: 'bulk-category', as: 'select', required: true, options: [{ value: '', label: 'Choose a category' }, ...categoryOptions], hint: 'The products will be in this category only.' });
    }
    if (key === 'price_percent') {
      fields.percent = createFormField({ label: 'Change in percent', name: 'bulk-percent', type: 'text', inputmode: 'decimal', required: true, hint: 'Use 10 to raise prices by 10%, or -5.5 to lower them by 5.5%.' });
    }
    if (key === 'discount_percent') {
      fields.percent = createFormField({ label: 'Discount in percent', name: 'bulk-discount', type: 'text', inputmode: 'decimal', required: true, hint: 'Between 1 and 90.' });
      fields.sale_start = createFormField({ label: 'Sale starts', name: 'bulk-sale-start', type: 'datetime-local', required: true });
      fields.sale_end = createFormField({ label: 'Sale ends', name: 'bulk-sale-end', type: 'datetime-local', required: true });
    }
    const message = h('p', { class: 'a-products__message', role: 'alert' });
    message.hidden = true;
    const content = h('div', { class: 'a-products__form' }, [...Object.values(fields).map((f) => f.el), message]);
    const cancel = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Cancel');
    const apply = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Continue');
    const modal = openModal({ title: `${BULK_ACTIONS[key].label} (${plural(count, 'product')})`, content, actions: [cancel, apply] });
    cancel.addEventListener('click', () => modal.close(undefined));
    apply.addEventListener('click', () => {
      const params = Object.fromEntries(Object.entries(fields).map(([name, f]) => [name, f.getValue()]));
      const checked = validateBulk(key, params, count);
      if (!checked.ok) {
        message.textContent = checked.error;
        message.hidden = false;
        return;
      }
      modal.close(params);
    });
    return modal.closed;
  }

  async function runBulk(key, ids, rows) {
    let params = {};
    if (BULK_ACTIONS[key].needsParams) {
      params = await askParams(key, ids.length);
      if (!params) return false;
    }
    const checked = validateBulk(key, params, ids.length);
    if (!checked.ok) {
      toast.fromError(new AppError('VALIDATION_FAILED', checked.error));
      return false;
    }
    const plan = planBulk(key, rows, checked.value);
    if (plan.apply.length === 0) {
      const why = plan.skipped[0]?.reason || 'Nothing to change.';
      toast.fromError(new AppError('VALIDATION_FAILED', `No product can be changed. ${why}`));
      return false;
    }
    const lines = [`${plural(plan.apply.length, 'product')} will be changed.`];
    if (plan.skipped.length) {
      const sample = plan.skipped.slice(0, 3).map((s) => `${s.name || 'A product'}: ${s.reason}`).join(' ');
      lines.push(`${plural(plan.skipped.length, 'product')} will be skipped. ${sample}`);
    }
    const ok = await confirmDialog({ title: BULK_ACTIONS[key].label, message: lines.join(' '), confirmLabel: 'Apply' });
    if (!ok) return false;
    const result = await adminProductService.bulk(plan.apply.map((p) => p.id), key, params);
    toast.success(`${plural(result.updated, 'product')} updated.`);
    return true;
  }

  async function runDelete(ids) {
    const ok = await confirmDialog({
      title: 'Delete products',
      message: `Delete ${plural(ids.length, 'product')}? Products that have order history cannot be deleted: if any selected product has one, nothing is deleted. Archive products instead if you only want to hide them.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return false;
    const result = await adminProductService.deleteMany(ids);
    toast.success(`${plural(result.updated, 'product')} deleted.`);
    return true;
  }

  const bulkActions = canManage
    ? [
        ...Object.keys(BULK_ACTIONS).map((key) => ({ label: BULK_ACTIONS[key].label, onRun: (ids, rows) => runBulk(key, ids, rows) })),
        { label: 'Delete', danger: true, onRun: (ids) => runDelete(ids) },
      ]
    : [];

  // ---------- table ----------
  function thumb(row) {
    if (!row.thumb?.path_480) return h('span', { class: 'a-products__thumb a-products__thumb--empty', 'aria-hidden': 'true' });
    return h('img', {
      class: 'a-products__thumb',
      src: adminProductService.imageUrl(row.thumb.path_480),
      alt: row.thumb.alt_text || '',
      width: 48,
      height: 48,
      loading: 'lazy',
    });
  }

  function priceCell(row) {
    const parts = [h('span', {}, money(row.price_minor))];
    if (row.discount_percent) {
      parts.push(h('span', { class: 'a-products__sale' }, ` ${row.discount_percent}% off`));
      parts.push(h('span', { class: 'a-products__was' }, ` ${money(row.base_price_minor)}`));
    }
    return h('span', {}, parts);
  }

  function rowActions(row) {
    const buttons = [h('a', { class: 'c-button c-button--secondary', href: `${EDIT_URL}${row.id}` }, canManage ? 'Edit' : 'Open')];
    if (!canManage) return h('div', { class: 'a-products__actions' }, buttons);
    buttons.push(
      h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: () => act(() => adminProductService.duplicate(row.id), 'A copy was added as a draft.') }, 'Duplicate'),
    );
    if (row.status === 'archived') {
      buttons.push(h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: () => act(() => adminProductService.restore(row.id, row.version), 'Product restored as a draft.') }, 'Restore'));
    } else {
      buttons.push(
        h('button', {
          type: 'button',
          class: 'c-button c-button--secondary',
          onClick: async () => {
            const ok = await confirmDialog({ title: 'Archive product', message: `Archive "${row.name}"? It is hidden from the shop. You can restore it later.`, confirmLabel: 'Archive' });
            if (ok) await act(() => adminProductService.archive(row.id, row.version), 'Product archived.');
          },
        }, 'Archive'),
      );
    }
    buttons.push(
      h('button', {
        type: 'button',
        class: 'c-button c-button--danger',
        onClick: async () => {
          const ok = await confirmDialog({
            title: 'Delete product',
            message: `Delete "${row.name}"? This is refused when the product has order history: archive it instead.`,
            confirmLabel: 'Delete',
            danger: true,
          });
          if (ok) await act(() => adminProductService.remove(row.id, row.version), 'Product deleted.');
        },
      }, 'Delete'),
    );
    return h('div', { class: 'a-products__actions' }, buttons);
  }

  const table = createDataTable({
    caption: 'Products',
    searchLabel: 'Search products',
    searchPlaceholder: 'Name or web address name',
    rowLabel: (row) => row.name,
    columns: [
      { key: 'thumb', label: 'Picture', render: thumb },
      {
        key: 'name',
        label: 'Name',
        sortable: true,
        render: (row) => h('span', { class: 'a-products__name' }, [h('a', { href: `${EDIT_URL}${row.id}` }, row.name), h('span', { class: 'a-products__slug' }, `/${row.slug}`)]),
      },
      {
        key: 'status',
        label: 'Status',
        sortable: true,
        render: (row) => h('span', { class: `a-products__badge a-products__badge--${row.state}` }, STATE_LABELS[row.state] || row.state),
      },
      { key: 'base_price_minor', label: 'Price', sortable: true, align: 'end', render: priceCell },
      { key: 'variant_count', label: 'Sizes', align: 'end', render: (row) => String(row.variant_count ?? 0) },
      { key: 'updated_at', label: 'Updated', sortable: true, render: (row) => dateText(row.updated_at) },
      { key: 'actions', label: 'Actions', render: rowActions },
    ],
    filters: [
      { key: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS },
      ...(categoryOptions.length ? [{ key: 'category', label: 'Category', type: 'select', options: categoryOptions }] : []),
    ],
    bulkActions,
    emptyState: {
      title: 'No products yet',
      message: canManage ? 'Add your first product, or import many at once from a CSV file.' : 'There are no products yet.',
      actionLabel: canManage ? 'Add a product' : undefined,
      href: canManage ? CREATE_URL : undefined,
    },
    fetchPage: async (query) => {
      const filters = query.filters || {};
      const { items, total } = await adminProductService.list({
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        status: filters.status || 'all',
        categoryId: filters.category || undefined,
        sort: { field: query.sortBy || 'updated_at', direction: query.sortBy ? query.sortDir : 'desc' },
      });
      return { rows: items, total };
    },
  });

  // ---------- toolbar buttons ----------
  const importer = createProductImport({ onDone: () => table.reload() });
  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const state = table.getState();
      const csv = await adminProductService.exportCsv({
        status: state.filters.status || undefined,
        categoryId: state.filters.category || undefined,
        search: state.search,
      });
      downloadTextFile(`products-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv');
      toast.success('The CSV file was downloaded.');
    } catch (error) {
      toast.fromError(error);
    }
    exportBtn.disabled = false;
  });

  const toolbar = h('div', { class: 'a-products__toolbar' }, []);
  if (canManage) {
    toolbar.append(h('a', { class: 'c-button c-button--primary', href: CREATE_URL }, 'Add a product'));
    const importBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Import CSV');
    importBtn.addEventListener('click', () => importer.open());
    toolbar.append(importBtn);
  }
  toolbar.append(exportBtn);

  const status = h('p', { class: 'a-products__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-products__lead' }, 'Your shop products. A scheduled product goes live by itself at the time you set. Archive a product to hide it without losing it.'),
    toolbar,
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
