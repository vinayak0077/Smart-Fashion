// @path: src/admin/pages/pages.js
/**
 * Content pages list (PLAN_P8_content 018): policy and info pages. Same pattern as articles.js, without label, order or scheduling
 * (only articles can be scheduled). Publish / Unpublish / Archive go through adminContentService.setState; the database checks
 * content.manage, the version and writes the audit entry.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminContentService } from '../../services/admin-content-service.js';
import { createDataTable } from '../components/data-table.js';
import { createAdminDrawer } from '../components/drawer.js';
import { createArticleForm } from '../components/article-form.js';
import { formFromRow, PAGE_KIND_LABELS } from '../lib/article-model.js';
import { allowedMoves, CONTENT_FILTER_LABELS, CONTENT_FILTERS, contentState, contentStateLabel, MOVE_LABELS } from '../lib/content-model.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/content.css';

const KIND = 'page';

function stateBadge(row) {
  const state = contentState(row);
  const tone = state === 'published' ? 'good' : state === 'draft' ? 'warn' : 'neutral';
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, contentStateLabel(state));
}

function dateText(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Content pages' });

  let table = null;
  let drawer = null;

  function ensureDrawer() {
    if (!drawer) drawer = createAdminDrawer({ title: 'Page' });
    if (!drawer.el.isConnected) document.body.append(drawer.el);
    return drawer;
  }

  async function openPage(id) {
    let row = null;
    if (id) {
      try {
        const data = await adminContentService.get(KIND, id);
        row = data?.item || data?.page || data || null;
      } catch (error) {
        toast.fromError(error);
        return;
      }
      if (!row) {
        toast.error('This page could not be found. Reload the page.');
        return;
      }
    }
    let version = row?.version ?? null;
    let currentId = row?.id ?? id ?? null;
    const status = row?.status ?? 'draft';
    const form = createArticleForm({ kind: KIND, initial: row ? formFromRow(row, KIND) : undefined });
    const notice = h('p', { class: 'a-orders__status', role: 'status' });
    const buttons = [];

    function setBusy(busy) {
      for (const b of buttons) b.disabled = busy;
    }

    async function save() {
      form.setErrors({});
      const result = await adminContentService.savePage({ id: currentId, form: form.getForm(), expectedVersion: version });
      currentId = result.id ?? currentId;
      version = result.version ?? version;
      return result;
    }

    async function run(task, doneText) {
      setBusy(true);
      notice.textContent = '';
      try {
        await task();
        toast.success(doneText);
        if (drawer) drawer.close();
        await table.reload();
      } catch (error) {
        const errors = error?.details?.errors;
        if (errors && Object.keys(errors).length) form.setErrors(errors);
        notice.textContent = error?.code === 'CONFLICT_VERSION'
          ? 'Someone else changed this page. Close this panel, reload the page and try again.'
          : userMessage(error);
        toast.fromError(error);
        setBusy(false);
      }
    }

    function move(to) {
      const text = to === 'published' ? 'The page was published.' : to === 'archived' ? 'The page was archived.' : 'The page is a draft again.';
      const button = h('button', { type: 'button', class: `c-button ${to === 'archived' ? 'c-button--secondary' : 'c-button--primary'}` }, MOVE_LABELS[to]);
      button.addEventListener('click', () => run(async () => {
        await save();
        await adminContentService.setState({ kind: KIND, id: currentId, to, expectedVersion: version });
      }, text));
      return button;
    }

    const saveBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Save');
    saveBtn.addEventListener('click', () => run(save, 'The page was saved.'));
    buttons.push(saveBtn);
    const actions = [saveBtn];
    for (const to of currentId ? allowedMoves(status) : ['published']) {
      const b = move(to);
      buttons.push(b);
      actions.push(b);
    }
    const close = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Close');
    close.addEventListener('click', () => drawer && drawer.close());
    actions.push(close);

    const d = ensureDrawer();
    d.setTitle(row ? 'Edit page' : 'New page');
    d.setBody(h('div', { class: 'a-content-drawer' }, [
      row ? h('p', { class: 'a-orders__hint' }, contentStateLabel(contentState(row))) : null,
      form.el,
      notice,
    ]));
    d.setActions(actions);
    d.open();
    form.focusFirst();
  }

  table = createDataTable({
    caption: 'Content pages',
    searchLabel: 'Search pages',
    searchPlaceholder: 'Title or address',
    rowLabel: (row) => row.title || '',
    columns: [
      {
        key: 'title',
        label: 'Title',
        sortable: true,
        render: (row) => {
          const open = h('button', { type: 'button', class: 'a-reviews__open' }, row.title || 'Open');
          open.addEventListener('click', () => openPage(row.id));
          return open;
        },
      },
      { key: 'page_kind', label: 'Type', render: (row) => PAGE_KIND_LABELS[row.page_kind || row.kind] || '' },
      { key: 'status', label: 'State', sortable: true, render: (row) => stateBadge(row) },
      { key: 'updated_at', label: 'Changed', sortable: true, render: (row) => dateText(row.updated_at) },
      {
        key: 'actions',
        label: 'Actions',
        render: (row) => {
          const open = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Edit');
          open.addEventListener('click', () => openPage(row.id));
          return open;
        },
      },
    ],
    filters: [{ key: 'status', label: 'Show', type: 'select', options: CONTENT_FILTERS.filter((v) => v !== 'scheduled').map((value) => ({ value, label: CONTENT_FILTER_LABELS[value] || value })) }],
    emptyState: { title: 'No pages found', message: 'Try a different search or filter, or add a new page.' },
    fetchPage: async (query) => {
      const { rows, total } = await adminContentService.list(KIND, query);
      return { rows, total };
    },
  });

  const newBtn = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'New page');
  newBtn.addEventListener('click', () => openPage(null));
  const statusLine = h('p', { class: 'a-orders__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Policy and information pages (shipping, returns, privacy and so on). Text is Markdown only. Saving keeps the state; press Publish to show a page on the shop.'),
    h('div', { class: 'a-orders__toolbar' }, [newBtn]),
    statusLine,
    table.el,
  );
  try {
    await table.reload();
  } catch (error) {
    statusLine.textContent = `${userMessage(error)} Reload the page to try again.`;
  }
}

main();

// END OF FILE
