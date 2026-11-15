// @path: src/admin/pages/articles.js
/**
 * Articles list (PLAN_P8_content 015): search, the Show filter (state), sort, numbered pages (data-table), a drawer to
 * create or edit an article (Markdown body with safe preview), and Publish / Schedule / Unpublish / Archive.
 * Everything goes through adminContentService; the database checks content.manage and the version again and writes the audit entry.
 * "Scheduled" is worked out (published with a future publish time), never stored.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminContentService } from '../../services/admin-content-service.js';
import { createDataTable } from '../components/data-table.js';
import { createAdminDrawer } from '../components/drawer.js';
import { createArticleForm } from '../components/article-form.js';
import { ARTICLE_LABEL_TEXT, formFromRow } from '../lib/article-model.js';
import { allowedMoves, CONTENT_FILTER_LABELS, CONTENT_FILTERS, contentState, contentStateLabel, MOVE_LABELS, scheduleWords } from '../lib/content-model.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/content.css';

const KIND = 'article';

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function stateBadge(row) {
  const state = contentState(row);
  const tone = state === 'published' ? 'good' : state === 'scheduled' || state === 'draft' ? 'warn' : 'neutral';
  return badge(contentStateLabel(state), tone);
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
  const layout = mountAdminLayout({ ctx, title: 'Articles' });

  let table = null;
  let drawer = null;

  function ensureDrawer() {
    if (!drawer) drawer = createAdminDrawer({ title: 'Article' });
    if (!drawer.el.isConnected) document.body.append(drawer.el);
    return drawer;
  }

  async function openArticle(id) {
    let row = null;
    if (id) {
      try {
        const data = await adminContentService.get(KIND, id);
        row = data?.item || data?.article || data || null;
      } catch (error) {
        toast.fromError(error);
        return;
      }
      if (!row) {
        toast.error('This article could not be found. Reload the page.');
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
      const result = await adminContentService.saveArticle({ id: currentId, form: form.getForm(), expectedVersion: version });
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
        if (error?.code === 'CONFLICT_VERSION') notice.textContent = 'Someone else changed this article. Close this panel, reload the page and try again.';
        else notice.textContent = userMessage(error);
        toast.fromError(error);
        setBusy(false);
      }
    }

    function move(to) {
      const label = MOVE_LABELS[to];
      const text = to === 'published' ? 'The article was published.' : to === 'archived' ? 'The article was archived.' : 'The article is a draft again.';
      const button = h('button', { type: 'button', class: `c-button ${to === 'archived' ? 'c-button--secondary' : 'c-button--primary'}` }, label);
      button.addEventListener('click', () => run(async () => {
        const { publish_at: publishAt } = form.getForm();
        await save();
        await adminContentService.setState({ kind: KIND, id: currentId, to, publishAt: to === 'published' && publishAt ? publishAt : null, expectedVersion: version });
      }, text));
      return button;
    }

    const saveBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Save');
    saveBtn.addEventListener('click', () => run(save, 'The article was saved.'));
    buttons.push(saveBtn);
    const actions = [saveBtn];
    // A new article is saved as a draft first; its state buttons appear the next time it is opened, except Publish which saves first.
    const moves = currentId ? allowedMoves(status) : ['published'];
    for (const to of moves) {
      const b = move(to);
      buttons.push(b);
      actions.push(b);
    }
    const close = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Close');
    close.addEventListener('click', () => drawer && drawer.close());
    actions.push(close);

    const words = row ? scheduleWords(row) : '';
    const body = h('div', { class: 'a-content-drawer' }, [
      row ? h('p', { class: 'a-orders__hint' }, [contentStateLabel(contentState(row)), words ? ` · ${words}` : ''].join('')) : null,
      form.el,
      notice,
    ]);
    const d = ensureDrawer();
    d.setTitle(row ? 'Edit article' : 'New article');
    d.setBody(body);
    d.setActions(actions);
    d.open();
    form.focusFirst();
  }

  table = createDataTable({
    caption: 'Articles',
    searchLabel: 'Search articles',
    searchPlaceholder: 'Title or address',
    rowLabel: (row) => row.title || '',
    columns: [
      {
        key: 'title',
        label: 'Title',
        sortable: true,
        render: (row) => {
          const open = h('button', { type: 'button', class: 'a-reviews__open' }, row.title || 'Open');
          open.addEventListener('click', () => openArticle(row.id));
          return open;
        },
      },
      { key: 'label', label: 'Label', render: (row) => ARTICLE_LABEL_TEXT[row.label || ''] || '' },
      { key: 'featured_rank', label: 'Featured order', render: (row) => (row.featured_rank === null || row.featured_rank === undefined ? '' : String(row.featured_rank)) },
      { key: 'status', label: 'State', sortable: true, render: (row) => stateBadge(row) },
      { key: 'publish_at', label: 'Publish time', sortable: true, render: (row) => dateText(row.publish_at) },
      { key: 'updated_at', label: 'Changed', sortable: true, render: (row) => dateText(row.updated_at) },
      {
        key: 'actions',
        label: 'Actions',
        render: (row) => {
          const open = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Edit');
          open.addEventListener('click', () => openArticle(row.id));
          return open;
        },
      },
    ],
    filters: [{ key: 'status', label: 'Show', type: 'select', options: CONTENT_FILTERS.map((value) => ({ value, label: CONTENT_FILTER_LABELS[value] || value })) }],
    emptyState: { title: 'No articles found', message: 'Try a different search or filter, or write a new article.' },
    fetchPage: async (query) => {
      const { rows, total } = await adminContentService.list(KIND, query);
      return { rows, total };
    },
  });

  const newBtn = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'New article');
  newBtn.addEventListener('click', () => openArticle(null));
  const status = h('p', { class: 'a-orders__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Write the stories shown in the Exploring section. Text is Markdown only. Saving keeps the state; press Publish to show an article on the shop, or set a publish time first to schedule it.'),
    h('div', { class: 'a-orders__toolbar' }, [newBtn]),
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
