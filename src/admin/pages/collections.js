// @path: src/admin/pages/collections.js
/**
 * Collections (PLAN_P8-A 019): table with search and a status filter, add and edit (drawer), move up/down, archive or
 * show again, delete (not for the storefront alias collections, not while products are in it), and product
 * assignment for hand-picked collections (search, add, remove, save). All through adminCatalogService.
 * Edits send the updated_at they loaded; a conflict message offers to reload that item. People without catalog.manage
 * see the table only.
 */
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminCatalogService } from '../../services/admin-catalog-service.js';
import { createAdminDrawer } from '../components/drawer.js';
import { confirmAction } from '../components/confirm-dialog.js';
import { COLLECTION_TYPES, COLLECTION_TYPE_LABELS, VISIBILITY_LABELS } from '../lib/catalog-admin-model.js';
import { moveId } from '../lib/category-tree.js';
import { isVersionConflict } from '../lib/edit-conflict.js';
import { slugify } from '../lib/slug.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/categories.css';

const STATUS_FILTER = [
  { value: '', label: 'All statuses' },
  { value: 'live', label: VISIBILITY_LABELS.live },
  { value: 'scheduled', label: VISIBILITY_LABELS.scheduled },
  { value: 'hidden', label: VISIBILITY_LABELS.hidden },
];
const TYPE_OPTIONS = COLLECTION_TYPES.map((value) => ({ value, label: COLLECTION_TYPE_LABELS[value] }));

function pad(n) {
  return String(n).padStart(2, '0');
}

/** ISO text -> the value a datetime-local box wants (the browser's own time zone). */
function toLocalInput(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function btn(label, onClick, { primary = false, danger = false, aria } = {}) {
  const cls = primary ? 'c-button--primary' : danger ? 'c-button--danger' : 'c-button--secondary';
  const b = h('button', { type: 'button', class: `c-button ${cls}`, 'aria-label': aria || label }, label);
  b.addEventListener('click', onClick);
  return b;
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const canManage = (ctx.who?.permissions ?? []).includes('catalog.manage');
  const layout = mountAdminLayout({ ctx, title: 'Collections' });
  let rows = [];

  const status = h('p', { class: 'a-catalog__status', role: 'status' }, 'Loading...');
  const tbody = h('tbody');
  const search = createFormField({ label: 'Search by name', name: 'collection-search', type: 'search' });
  const filter = createFormField({ label: 'Status', name: 'collection-status', as: 'select', options: STATUS_FILTER, value: '' });
  const formDrawer = createAdminDrawer({ title: 'Collection' });
  const productsDrawer = createAdminDrawer({ title: 'Products' });

  function ensureMounted(d) {
    if (!d.el.isConnected) document.body.append(d.el);
  }

  async function load() {
    try {
      rows = (await adminCatalogService.listCollections()).rows;
      rows.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.name).localeCompare(String(b.name)));
      status.textContent = '';
    } catch (error) {
      rows = [];
      status.textContent = `${userMessage(error)} Reload the page to try again.`;
    }
    render();
  }

  async function run(buttons, work) {
    buttons.forEach((b) => (b.disabled = true));
    try {
      await work();
    } catch (error) {
      toast.fromError(error);
    }
    buttons.forEach((b) => (b.disabled = false));
  }

  function visibleRows() {
    const term = search.getValue().trim().toLowerCase();
    const wanted = filter.getValue();
    return rows.filter((row) => (!term || `${row.name} ${row.slug}`.toLowerCase().includes(term)) && (!wanted || row.visibility === wanted));
  }

  function actionsFor(row) {
    const all = [];
    const add = (label, onClick, opts) => {
      const b = btn(label, () => run(all, onClick), opts);
      all.push(b);
      return b;
    };
    const filtering = visibleRows().length !== rows.length;
    const ids = rows.map((r) => r.id);
    const full = rows.findIndex((r) => r.id === row.id);
    const up = add('Move up', async () => {
      await adminCatalogService.reorderCollections(moveId(ids, full, full - 1));
      await load();
    }, { aria: `Move ${row.name} up` });
    const down = add('Move down', async () => {
      await adminCatalogService.reorderCollections(moveId(ids, full, full + 1));
      await load();
    }, { aria: `Move ${row.name} down` });
    up.disabled = filtering || full === 0;
    down.disabled = filtering || full === rows.length - 1;
    const list = [
      add('Edit', () => openForm(row), { aria: `Edit ${row.name}` }),
      up,
      down,
      add(row.is_active === false ? 'Show' : 'Archive', async () => {
        await adminCatalogService.setCollectionActive(row.id, row.is_active === false, row.updated_at);
        toast.success(row.is_active === false ? 'Collection is visible again.' : 'Collection archived.');
        await load();
      }, { aria: `${row.is_active === false ? 'Show' : 'Archive'} ${row.name}` }),
    ];
    if (row.type === 'manual') list.splice(1, 0, add('Products', () => openProducts(row), { aria: `Products in ${row.name}` }));
    if (!row.is_alias) {
      list.push(add('Delete', async () => {
        const result = await confirmAction({
          title: 'Delete collection',
          message: `Delete "${row.name}"? This works only when it has no products. Archive it instead if you only want to hide it.`,
          confirmLabel: 'Delete',
          danger: true,
          onConfirm: () => adminCatalogService.deleteCollection(row.id),
        });
        if (result.confirmed) {
          toast.success('Collection deleted.');
          await load();
        }
      }, { danger: true, aria: `Delete ${row.name}` }));
    }
    return h('div', { class: 'a-catalog__cell-actions' }, canManage ? list : []);
  }

  function render() {
    const shown = visibleRows();
    tbody.replaceChildren(
      ...shown.map((row) =>
        h('tr', {}, [
          h('td', {}, [h('strong', {}, row.name), h('div', { class: 'a-tree__meta' }, `/${row.slug}${row.is_alias ? ' · used by a shop page' : ''}`)]),
          h('td', {}, COLLECTION_TYPE_LABELS[row.type] || row.type),
          h('td', {}, [h('span', { class: 'a-catalog__badge' }, VISIBILITY_LABELS[row.visibility] || row.visibility)]),
          h('td', {}, row.type === 'manual' ? String(row.product_count || 0) : 'Automatic'),
          h('td', {}, [actionsFor(row)]),
        ]),
      ),
    );
    if (!status.textContent || status.dataset.kind === 'empty') {
      status.dataset.kind = 'empty';
      status.textContent = shown.length === 0 ? (rows.length === 0 ? 'No collections yet. Use "Add a collection" to create the first one.' : 'No collections match your search.') : '';
    }
  }

  function openForm(row) {
    const editing = Boolean(row);
    const alias = Boolean(row?.is_alias);
    const fields = {
      name: createFormField({ label: 'Name', name: 'collection-name', type: 'text', required: true, maxlength: 120, value: row?.name || '' }),
      slug: createFormField({
        label: 'Web address name (slug)',
        name: 'collection-slug',
        type: 'text',
        maxlength: 80,
        value: row?.slug || '',
        disabled: alias,
        hint: alias ? 'A shop page uses this address, so it cannot change.' : 'Part of the page address. Leave empty to make it from the name.',
      }),
      type: createFormField({ label: 'Type', name: 'collection-type', as: 'select', options: TYPE_OPTIONS, value: row?.type || 'manual', hint: 'Automatic collections fill themselves; only hand-picked ones let you choose products.' }),
      description: createFormField({ label: 'Description', name: 'collection-description', as: 'textarea', rows: 4, maxlength: 2000, value: row?.description || '' }),
      image_path: createFormField({ label: 'Image path (optional)', name: 'collection-image', type: 'text', maxlength: 500, value: row?.image_path || '', hint: 'The file path of an image already uploaded to the content-images storage, for example collections/summer.jpg.' }),
      publish_at: createFormField({ label: 'Show from (optional)', name: 'collection-publish', type: 'datetime-local', value: toLocalInput(row?.publish_at), hint: 'Leave empty to show it straight away.' }),
      meta_title: createFormField({ label: 'Search title (SEO)', name: 'collection-meta-title', type: 'text', maxlength: 160, value: row?.meta_title || '' }),
      meta_description: createFormField({ label: 'Search description (SEO)', name: 'collection-meta-description', as: 'textarea', rows: 3, maxlength: 320, value: row?.meta_description || '' }),
    };
    let slugTouched = editing;
    fields.slug.control.addEventListener('input', () => {
      slugTouched = true;
    });
    fields.name.control.addEventListener('input', () => {
      if (!slugTouched) fields.slug.setValue(slugify(fields.name.getValue()));
    });

    const message = h('p', { class: 'a-catalog__message', role: 'alert' });
    message.hidden = true;
    const form = h('form', { class: 'a-catalog__form', noValidate: true }, [...Object.values(fields).map((f) => f.el), message]);
    const saveBtn = btn('Save', () => save(), { primary: true });
    const cancelBtn = btn('Cancel', () => formDrawer.close());
    const reloadBtn = btn('Reload this collection', async () => {
      await load();
      const fresh = rows.find((r) => r.id === row.id);
      if (fresh) openForm(fresh);
      else formDrawer.close();
    });
    reloadBtn.hidden = true;

    let busy = false;
    function showError(error) {
      const map = error?.details?.errors ?? error?.errors ?? {};
      let marked = false;
      for (const [key, text] of Object.entries(map)) {
        if (fields[key]) {
          fields[key].setError(text);
          marked = true;
        }
      }
      message.textContent = marked ? 'Please fix the marked fields.' : userMessage(error);
      message.hidden = false;
      reloadBtn.hidden = !isVersionConflict(error);
    }

    async function save() {
      if (busy) return;
      busy = true;
      saveBtn.disabled = true;
      message.hidden = true;
      Object.values(fields).forEach((f) => f.setError(''));
      try {
        const input = Object.fromEntries(Object.entries(fields).map(([key, f]) => [key, f.getValue()]));
        if (alias) input.slug = row.slug;
        input.is_active = row ? row.is_active !== false : true;
        if (row) {
          input.id = row.id;
          input.expected_updated_at = row.updated_at;
        }
        await adminCatalogService.saveCollection(input);
        toast.success(editing ? 'Collection saved.' : 'Collection added.');
        formDrawer.close();
        await load();
      } catch (error) {
        showError(error);
      }
      busy = false;
      saveBtn.disabled = false;
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      save();
    });
    formDrawer.setTitle(editing ? `Edit ${row.name}` : 'Add a collection');
    formDrawer.setBody(form);
    formDrawer.setActions([saveBtn, cancelBtn, reloadBtn]);
    ensureMounted(formDrawer);
    formDrawer.open();
    fields.name.control.focus();
  }

  async function openProducts(row) {
    productsDrawer.setTitle(`Products in ${row.name}`);
    productsDrawer.setBody(h('p', { class: 'a-catalog__status' }, 'Loading...'));
    productsDrawer.setActions([]);
    ensureMounted(productsDrawer);
    productsDrawer.open();
    let selected;
    try {
      selected = await adminCatalogService.getCollectionProducts(row.id);
    } catch (error) {
      productsDrawer.setBody(h('p', { class: 'a-catalog__message', role: 'alert' }, userMessage(error)));
      return;
    }
    let found = [];
    const pickedList = h('ul', { class: 'a-catalog__picks' });
    const foundList = h('ul', { class: 'a-catalog__picks' });
    const note = h('p', { class: 'a-catalog__status', role: 'status' });
    const productSearch = createFormField({ label: 'Find a product to add', name: 'collection-product-search', type: 'search', placeholder: 'Type at least 2 letters' });
    const statusText = (p) => (p.status && p.status !== 'active' ? ` (${p.status})` : '');

    function renderPicked() {
      pickedList.replaceChildren(
        ...(selected.length === 0
          ? [h('li', { class: 'a-tree__meta' }, 'No products yet.')]
          : selected.map((p) =>
              h('li', { class: 'a-catalog__pick' }, [
                h('span', {}, `${p.name}${statusText(p)}`),
                btn('Remove', () => {
                  selected = selected.filter((x) => x.id !== p.id);
                  renderPicked();
                  renderFound();
                }, { aria: `Remove ${p.name}` }),
              ]),
            )),
      );
    }
    function renderFound() {
      const have = new Set(selected.map((p) => p.id));
      foundList.replaceChildren(
        ...found
          .filter((p) => !have.has(p.id))
          .map((p) =>
            h('li', { class: 'a-catalog__pick' }, [
              h('span', {}, `${p.name}${statusText(p)}`),
              btn('Add', () => {
                selected = [...selected, p];
                renderPicked();
                renderFound();
              }, { aria: `Add ${p.name}` }),
            ]),
          ),
      );
    }

    let timer = null;
    let token = 0;
    async function runSearch() {
      const term = productSearch.getValue().trim();
      const mine = ++token;
      note.textContent = '';
      if (term.length < 2) {
        found = [];
        renderFound();
        return;
      }
      try {
        const result = await adminCatalogService.searchProducts(term);
        if (mine !== token) return;
        found = result;
        renderFound();
        if (found.length === 0) note.textContent = 'No products found.';
      } catch (error) {
        if (mine === token) note.textContent = userMessage(error);
      }
    }
    productSearch.control.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(runSearch, 300);
    });

    const saveProducts = btn('Save products', async () => {
      saveProducts.disabled = true;
      try {
        await adminCatalogService.setCollectionProducts(row.id, selected.map((p) => p.id));
        toast.success('Products saved.');
        productsDrawer.close();
        await load();
      } catch (error) {
        note.textContent = userMessage(error);
      }
      saveProducts.disabled = false;
    }, { primary: true });

    renderPicked();
    renderFound();
    productsDrawer.setBody(
      h('div', {}, [
        h('p', { class: 'a-catalog__subhead' }, 'In this collection'),
        pickedList,
        productSearch.el,
        note,
        foundList,
      ]),
    );
    productsDrawer.setActions([saveProducts, btn('Close', () => productsDrawer.close())]);
  }

  search.control.addEventListener('input', () => {
    status.textContent = '';
    status.dataset.kind = '';
    render();
  });
  filter.control.addEventListener('change', () => {
    status.textContent = '';
    status.dataset.kind = '';
    render();
  });

  layout.content.append(
    h('p', { class: 'a-catalog__lead' }, 'Collections are groups of products for the shop, such as New arrivals or Summer edit. New arrivals, Sale, Trending and Featured are used by shop pages: archive them if you want them hidden, but they cannot be deleted or renamed in the address.'),
  );
  const bar = [search.el, filter.el];
  if (canManage) bar.push(btn('Add a collection', () => openForm(null), { primary: true }));
  layout.content.append(
    h('div', { class: 'a-catalog__toolbar' }, bar),
    status,
    h('div', { class: 'a-catalog__table-wrap' }, [
      h('table', { class: 'a-catalog__table' }, [
        h('caption', { class: 'a-catalog__sr' }, 'Collections'),
        h('thead', {}, [h('tr', {}, ['Name', 'Type', 'Status', 'Products', 'Actions'].map((t) => h('th', { scope: 'col' }, t)))]),
        tbody,
      ]),
    ]),
  );
  await load();
}

main();

// END OF FILE
