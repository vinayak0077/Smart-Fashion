// @path: src/admin/components/data-table.js
/**
 * data-table.js (PLAN_P7 020): server-side admin table over src/admin/lib/table-state.js (D33).
 * The server does the paging, sorting and filtering; this component only draws one page and asks for the next.
 *
 *   const table = createDataTable({
 *     caption: 'Orders',
 *     columns: [{ key: 'number', label: 'Order', sortable: true, render: (row) => h('a', { href: `...` }, row.number) }],
 *     filters: [{ key: 'status', label: 'Status', type: 'select', options: [{ value: 'paid', label: 'Paid' }] }],
 *     bulkActions: [{ label: 'Mark as packed', onRun: async (ids) => {...} }],   // return false to say "cancelled"
 *     fetchPage: async (query) => ({ rows: [...], total: 140 }),                  // query = toQuery(state)
 *   });
 *   layout.content.append(table.el);  await table.reload();
 *
 * Selection is per page and is cleared whenever the page, sort, search or filters change. The address bar is kept in
 * step (page, size, sort, search, filters) so a filtered list can be shared. Cell text is set with textContent.
 */
import { createEmptyState } from './empty-state.js';
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { userMessage } from '../../core/errors.js';
import { h } from '../../core/dom.js';
import {
  activeFilters,
  clearFilters,
  clearSelection,
  createTableState,
  fromSearchParams,
  pageCount,
  pageWindow,
  setFilter,
  setPage,
  setPageSize,
  setSearch,
  toQuery,
  toSearchParams,
  toggleAll,
  toggleRow,
  toggleSort,
} from '../lib/table-state.js';
import '../../styles/components/basics.css';
import '../../styles/admin/data-table.css';

const PAGE_SIZES = [25, 50, 100];
const TYPE_DELAY_MS = 350;

/**
 * @param {{ columns: Array<{ key: string, label: string, sortable?: boolean, align?: 'end', render?: (row: object) => Node|string|number|null }>,
 *           fetchPage: (query: object) => Promise<{ rows: object[], total: number }>, caption: string,
 *           getRowId?: (row: object) => string|number, rowLabel?: (row: object) => string,
 *           filters?: Array<{ key: string, label: string, type?: 'select'|'text'|'date', options?: Array<{ value: string, label: string }> }>,
 *           bulkActions?: Array<{ label: string, danger?: boolean, onRun: (ids: Array<string|number>, rows: object[]) => Promise<unknown> }>,
 *           searchLabel?: string, searchPlaceholder?: string, hideSearch?: boolean,
 *           emptyState?: { title: string, message?: string, actionLabel?: string, href?: string },
 *           syncUrl?: boolean, initialState?: object }} options
 */
export function createDataTable({
  columns,
  fetchPage,
  caption,
  getRowId = (row) => row.id,
  rowLabel,
  filters = [],
  bulkActions = [],
  searchLabel = 'Search',
  searchPlaceholder,
  hideSearch = false,
  emptyState,
  syncUrl = true,
  initialState,
} = {}) {
  if (!Array.isArray(columns) || columns.length === 0) throw new Error('createDataTable(): columns are required');
  if (typeof fetchPage !== 'function') throw new Error('createDataTable(): fetchPage is required');
  if (!caption) throw new Error('createDataTable(): a caption is required (it names the table for screen readers)');

  const filterKeys = filters.map((f) => f.key);
  let state = initialState
    ? createTableState(initialState)
    : syncUrl
      ? fromSearchParams(new URLSearchParams(location.search), filterKeys)
      : createTableState();
  let data = { rows: [], total: 0 };
  let error = null;
  let loaded = false;
  let requestId = 0;
  let pendingFocus = null;
  let bulkBusy = false;
  let timer = null;

  // ---------- toolbar (built once, so typing keeps focus) ----------
  const toolbar = h('div', { class: 'a-table__toolbar', role: 'search' });
  const searchField = hideSearch
    ? null
    : createFormField({
        label: searchLabel,
        name: 'q',
        type: 'search',
        value: state.search,
        placeholder: searchPlaceholder,
        autocomplete: 'off',
        onInput: (value) => later(() => apply(setSearch(state, value))),
      });
  if (searchField) {
    searchField.control.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        clearTimeout(timer);
        apply(setSearch(state, searchField.getValue()));
      }
    });
    toolbar.append(searchField.el);
  }

  const filterFields = new Map();
  for (const f of filters) {
    const type = f.type || 'select';
    const field = createFormField({
      label: f.label,
      name: f.key,
      as: type === 'select' ? 'select' : 'input',
      type: type === 'date' ? 'date' : 'text',
      options: type === 'select' ? [{ value: '', label: 'All' }, ...(f.options || [])] : [],
      value: String(state.filters[f.key] ?? ''),
      autocomplete: 'off',
      onInput: (value) => (type === 'text' ? later(() => apply(setFilter(state, f.key, value))) : apply(setFilter(state, f.key, value))),
    });
    filterFields.set(f.key, field);
    toolbar.append(field.el);
  }

  const clearButton = h('button', { type: 'button', class: 'c-button c-button--secondary a-table__clear', onClick: () => apply(clearFilters(state)) }, 'Clear filters');
  clearButton.hidden = true;
  toolbar.append(clearButton);

  // ---------- parts that are redrawn ----------
  const statusEl = h('p', { class: 'c-sr-only', role: 'status' });
  const bulkBar = h('div', { class: 'a-table__bulk', role: 'region', 'aria-label': 'Bulk actions' });
  bulkBar.hidden = true;
  const scroll = h('div', { class: 'a-table__scroll' });
  const footer = h('div', { class: 'a-table__footer' });
  const root = h('div', { class: 'a-table' }, [toolbar, statusEl, bulkBar, scroll, footer]);

  function later(fn) {
    clearTimeout(timer);
    timer = setTimeout(fn, TYPE_DELAY_MS);
  }

  function apply(next) {
    state = next;
    pendingFocus = null;
    return load();
  }

  function setLoading(on) {
    root.classList.toggle('is-loading', on);
    scroll.setAttribute('aria-busy', String(on));
    if (on) statusEl.textContent = 'Loading';
  }

  function writeUrl() {
    if (!syncUrl) return;
    const qs = toSearchParams(state).toString();
    history.replaceState(history.state, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`);
  }

  async function load() {
    const ticket = ++requestId;
    setLoading(true);
    try {
      const result = await fetchPage(toQuery(state));
      if (ticket !== requestId) return;
      const rows = Array.isArray(result?.rows) ? result.rows : [];
      const total = Number.isFinite(result?.total) ? result.total : rows.length;
      if (rows.length === 0 && total > 0 && state.page > 1) {
        state = setPage(state, pageCount(total, state.pageSize)); // the list got shorter: go to the last page
        return load();
      }
      data = { rows, total };
      error = null;
      loaded = true;
    } catch (caught) {
      if (ticket !== requestId) return;
      if (caught?.details?.aborted === true) return;
      error = caught;
    }
    setLoading(false);
    writeUrl();
    draw();
    return undefined;
  }

  // ---------- drawing ----------
  function cell(column, row) {
    const td = h('td', { class: column.align === 'end' ? 'a-table__cell a-table__cell--end' : 'a-table__cell' });
    const value = column.render ? column.render(row) : row[column.key];
    if (value === null || value === undefined || value === '') td.textContent = '\u2014';
    else if (typeof Node !== 'undefined' && value instanceof Node) td.append(value);
    else td.textContent = String(value);
    return td;
  }

  function headerCell(column) {
    const th = h('th', { scope: 'col', class: column.align === 'end' ? 'a-table__th a-table__th--end' : 'a-table__th' });
    if (!column.sortable) {
      th.textContent = column.label;
      return th;
    }
    const sorted = state.sortBy === column.key;
    th.setAttribute('aria-sort', sorted ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
    const mark = sorted ? (state.sortDir === 'asc' ? ' \u25B2' : ' \u25BC') : '';
    th.append(
      h(
        'button',
        {
          type: 'button',
          class: 'a-table__sort',
          dataset: { sort: column.key },
          onClick: () => {
            const next = toggleSort(state, column.key);
            state = next;
            pendingFocus = `[data-sort="${column.key}"]`;
            load();
          },
        },
        [column.label, h('span', { 'aria-hidden': 'true' }, mark)],
      ),
    );
    return th;
  }

  function drawBulk() {
    const count = state.selected.length;
    bulkBar.hidden = bulkActions.length === 0 || count === 0;
    if (bulkBar.hidden) return bulkBar.replaceChildren();
    bulkBar.replaceChildren(
      h('p', { class: 'a-table__bulk-count' }, `${count} selected`),
      ...bulkActions.map((action) =>
        h(
          'button',
          { type: 'button', class: `c-button ${action.danger ? 'c-button--danger' : 'c-button--secondary'}`, disabled: bulkBusy, onClick: () => runBulk(action) },
          action.label,
        ),
      ),
      h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: () => { state = clearSelection(state); draw(); } }, 'Clear selection'),
    );
    return undefined;
  }

  async function runBulk(action) {
    if (bulkBusy || state.selected.length === 0) return;
    const ids = [...state.selected];
    const rows = data.rows.filter((row) => ids.includes(getRowId(row)));
    bulkBusy = true;
    drawBulk();
    try {
      const result = await action.onRun(ids, rows);
      if (result !== false) {
        state = clearSelection(state);
        bulkBusy = false;
        await load();
        return;
      }
    } catch (caught) {
      toast.fromError(caught);
    }
    bulkBusy = false;
    drawBulk();
  }

  function drawTable() {
    if (error) {
      const retry = h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: () => load() }, 'Try again');
      scroll.replaceChildren(
        h('div', { class: 'c-state c-state--error' }, [
          h('h2', { class: 'c-state__title' }, 'We could not load this list'),
          h('p', { class: 'c-state__message' }, userMessage(error)),
          retry,
        ]),
      );
      return;
    }
    if (loaded && data.rows.length === 0) {
      const filtered = state.search !== '' || Object.keys(activeFilters(state)).length > 0;
      scroll.replaceChildren(
        filtered
          ? createEmptyState({ title: 'No results', message: 'Nothing matches the search or filters.', actionLabel: 'Clear filters', onAction: () => apply(clearFilters(state)) })
          : createEmptyState({ title: emptyState?.title || 'Nothing here yet', message: emptyState?.message, actionLabel: emptyState?.actionLabel, href: emptyState?.href }),
      );
      return;
    }
    const pageIds = data.rows.map(getRowId);
    const selectable = bulkActions.length > 0;
    const headRow = h('tr', {});
    if (selectable) {
      const all = pageIds.length > 0 && pageIds.every((id) => state.selected.includes(id));
      const some = pageIds.some((id) => state.selected.includes(id));
      const box = h('input', { type: 'checkbox', class: 'a-table__check', 'aria-label': 'Select all rows on this page', checked: all, onChange: () => { state = toggleAll(state, pageIds); draw(); } });
      box.indeterminate = some && !all;
      headRow.append(h('th', { scope: 'col', class: 'a-table__th a-table__th--check' }, [box]));
    }
    columns.forEach((column) => headRow.append(headerCell(column)));
    const body = h(
      'tbody',
      {},
      data.rows.map((row) => {
        const id = getRowId(row);
        const tr = h('tr', { class: state.selected.includes(id) ? 'is-selected' : undefined });
        if (selectable) {
          const label = rowLabel ? rowLabel(row) : String(id);
          tr.append(
            h('td', { class: 'a-table__cell a-table__cell--check' }, [
              h('input', { type: 'checkbox', class: 'a-table__check', 'aria-label': `Select ${label}`, checked: state.selected.includes(id), onChange: () => { state = toggleRow(state, id); draw(); } }),
            ]),
          );
        }
        columns.forEach((column) => tr.append(cell(column, row)));
        return tr;
      }),
    );
    scroll.replaceChildren(h('table', { class: 'a-table__table' }, [h('caption', { class: 'c-sr-only' }, caption), h('thead', {}, [headRow]), body]));
  }

  function pageButton(label, page, { current = false, disabled = false, text } = {}) {
    return h(
      'button',
      {
        type: 'button',
        class: 'a-table__page',
        'aria-label': label,
        'aria-current': current ? 'page' : undefined,
        disabled,
        dataset: { page: String(page) },
        onClick: () => {
          state = setPage(state, page);
          pendingFocus = `[data-page="${page}"]`;
          load();
        },
      },
      text ?? String(page),
    );
  }

  function drawFooter() {
    const pages = pageCount(data.total, state.pageSize);
    if (error || data.total === 0) {
      footer.replaceChildren();
      statusEl.textContent = error ? 'Could not load' : loaded ? 'No rows' : '';
      return;
    }
    const first = (state.page - 1) * state.pageSize + 1;
    const last = Math.min(state.page * state.pageSize, data.total);
    const summary = `Showing ${first} to ${last} of ${data.total}`;
    statusEl.textContent = summary;

    const sizeSelect = h(
      'select',
      { class: 'c-field__control a-table__size', id: 'a-table-size', onChange: (event) => apply(setPageSize(state, event.target.value)) },
      PAGE_SIZES.map((n) => h('option', { value: String(n), selected: n === state.pageSize }, String(n))),
    );
    const numbers = pageWindow(state.page, pages).map((p) => (p === null ? h('span', { class: 'a-table__gap', 'aria-hidden': 'true' }, '\u2026') : pageButton(`Page ${p}`, p, { current: p === state.page })));
    footer.replaceChildren(
      h('p', { class: 'a-table__summary' }, summary),
      h('label', { class: 'a-table__size-label', for: 'a-table-size' }, ['Rows per page ', sizeSelect]),
      h('nav', { class: 'a-table__pages', 'aria-label': `${caption} pages` }, [
        pageButton('Previous page', state.page - 1, { disabled: state.page <= 1, text: 'Previous' }),
        ...numbers,
        pageButton('Next page', state.page + 1, { disabled: state.page >= pages, text: 'Next' }),
      ]),
    );
  }

  function draw() {
    const hasFilters = state.search !== '' || Object.keys(activeFilters(state)).length > 0;
    clearButton.hidden = !hasFilters;
    drawBulk();
    drawTable();
    drawFooter();
    if (pendingFocus) {
      root.querySelector(pendingFocus)?.focus();
      pendingFocus = null;
    }
  }

  return {
    el: root,
    /** Loads the current page again (after a save, a bulk action, ...). */
    reload: () => load(),
    getState: () => state,
    /** Set a filter from code (for example a stat card link); the field and the list both update. */
    setFilterValue(key, value) {
      filterFields.get(key)?.setValue(String(value ?? ''));
      return apply(setFilter(state, key, value));
    },
    destroy() {
      clearTimeout(timer);
      requestId += 1;
      root.remove();
    },
  };
}

// END OF FILE
