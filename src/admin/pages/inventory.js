// @path: src/admin/pages/inventory.js
/**
 * Inventory page (PLAN_P8-C 011): one row per size with on hand, held for orders (reserved), available and status;
 * search by product, SKU, size or colour; filter low / out of stock; sort; numbered pages (data-table); export CSV;
 * change stock and low-stock level (drawer); history of one size (drawer); products that run out often.
 * Everything goes through adminInventoryService; the database repeats every rule. People with inventory.view but not
 * inventory.manage see the numbers and the history but no buttons that change anything.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminInventoryService } from '../../services/admin-inventory-service.js';
import { createDataTable } from '../components/data-table.js';
import { createInventoryAdjust } from '../components/inventory-adjust.js';
import { createInventoryHistory, createStockoutPanel } from '../components/inventory-history.js';
import { downloadTextFile } from '../lib/download-text.js';
import { inventoryCsv } from '../lib/inventory-csv.js';
import { STATUS_LABELS } from '../lib/inventory-model.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/inventory.css';

const EDIT_URL = '/admin/product-edit.html?id=';
const FILTER_OPTIONS = [
  { value: 'low', label: 'Low stock' },
  { value: 'out', label: 'Out of stock' },
];

function summaryCard(label) {
  const value = h('span', { class: 'a-inv__card-value' }, '0');
  const el = h('div', { class: 'a-inv__card' }, [h('span', { class: 'a-inv__card-label' }, label), value]);
  return { el, set: (n) => { value.textContent = String(n ?? 0); } };
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const permissions = ctx.who?.permissions ?? [];
  const canManage = permissions.includes('inventory.manage');
  const canOpenProduct = permissions.includes('catalog.manage');
  const layout = mountAdminLayout({ ctx, title: 'Inventory' });

  const cardAll = summaryCard('Sizes');
  const cardLow = summaryCard('Low stock');
  const cardOut = summaryCard('Out of stock');

  const stockouts = createStockoutPanel();
  const history = createInventoryHistory();
  const adjust = createInventoryAdjust({
    onDone: () => {
      table.reload();
      stockouts.load();
    },
  });

  function productCell(row) {
    const name = canOpenProduct ? h('a', { href: `${EDIT_URL}${row.product_id}` }, row.product_name) : h('span', {}, row.product_name);
    return h('span', { class: 'a-inv__name' }, [
      name,
      row.is_active ? null : h('span', { class: 'a-inv__sub' }, 'Size is switched off in the shop'),
    ]);
  }

  function numberCell(key) {
    return (row) => h('span', { class: 'a-inv__num' }, String(row[key] ?? 0));
  }

  function statusCell(row) {
    return h('span', { class: `a-inv__badge a-inv__badge--${row.status}` }, STATUS_LABELS[row.status] || row.status);
  }

  function actionsCell(row) {
    const buttons = [h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: () => history.open(row) }, 'History')];
    if (canManage) {
      buttons.unshift(h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: () => adjust.open(row) }, 'Change stock'));
    }
    return h('div', { class: 'a-inv__actions' }, buttons);
  }

  const table = createDataTable({
    caption: 'Inventory by size',
    searchLabel: 'Search inventory',
    searchPlaceholder: 'Product, SKU, size or colour',
    rowLabel: (row) => `${row.product_name} ${row.color} ${row.size}`,
    columns: [
      { key: 'product', label: 'Product', sortable: true, render: productCell },
      { key: 'color', label: 'Colour', sortable: true, render: (row) => row.color || '' },
      { key: 'size', label: 'Size', sortable: true, render: (row) => row.size },
      { key: 'sku', label: 'SKU', sortable: true, render: (row) => h('span', { class: 'a-inv__sku' }, row.sku) },
      { key: 'on_hand', label: 'On hand', sortable: true, align: 'end', render: numberCell('on_hand') },
      { key: 'reserved', label: 'Held for orders', sortable: true, align: 'end', render: numberCell('reserved') },
      { key: 'available', label: 'Available', sortable: true, align: 'end', render: numberCell('available') },
      { key: 'threshold', label: 'Low at', sortable: true, align: 'end', render: (row) => h('span', { class: 'a-inv__num' }, row.low_stock_threshold > 0 ? String(row.low_stock_threshold) : 'Off') },
      { key: 'status', label: 'Status', render: statusCell },
      { key: 'actions', label: 'Actions', render: actionsCell },
    ],
    filters: [{ key: 'filter', label: 'Stock', type: 'select', options: FILTER_OPTIONS }],
    bulkActions: [],
    emptyState: {
      title: 'No stock records found',
      message: 'Stock appears here when a product has sizes. Try a different search, or add sizes to a product.',
      actionLabel: 'Go to products',
      href: '/admin/products.html',
    },
    fetchPage: async (query) => {
      const filters = query.filters || {};
      const data = await adminInventoryService.list({
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        filter: filters.filter || 'all',
        sort: { field: query.sortBy || 'product', direction: query.sortBy ? query.sortDir : 'asc' },
      });
      cardAll.set(data.counts.all);
      cardLow.set(data.counts.low);
      cardOut.set(data.counts.out);
      return { rows: data.rows.map((r) => ({ ...r, id: r.variant_id })), total: data.total };
    },
  });

  // ---------- toolbar ----------
  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const state = table.getState();
      const rows = await adminInventoryService.exportRows({ search: state.search, filter: state.filters.filter || 'all' });
      downloadTextFile(`inventory-${new Date().toISOString().slice(0, 10)}.csv`, inventoryCsv(rows), 'text/csv');
      toast.success('The CSV file was downloaded.');
    } catch (error) {
      toast.fromError(error);
    }
    exportBtn.disabled = false;
  });

  const status = h('p', { class: 'a-inv__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-inv__lead' }, 'Stock by product size. Available = on hand minus the units held for open orders. The card numbers follow your search.'),
    h('div', { class: 'a-inv__cards' }, [cardAll.el, cardLow.el, cardOut.el]),
    h('div', { class: 'a-inv__toolbar' }, [exportBtn]),
    status,
    table.el,
    stockouts.el,
  );

  try {
    await table.reload();
  } catch (error) {
    status.textContent = `${userMessage(error)} Reload the page to try again.`;
  }
  stockouts.load();
}

main();

// END OF FILE
