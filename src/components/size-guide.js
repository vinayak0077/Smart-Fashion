// Size guide modal (Phase 3, plan item 024).
// Shows the product's size guide (category default or product override, already
// resolved by the catalog layer into product.size_guide) inside the shared modal.
//
// ASSUMED (I have not seen the size_guides columns): the guide is an object that may have
//   title | name              heading text
//   table | chart | data      { columns: string[], rows: (string|number)[][] | object[] }
//   columns + rows            same as above, directly on the guide
//   notes | description | body_text   plain text, blank line = new paragraph
//   body_html                 already sanitised by the service (shown with setSafeHTML)
// If the real names differ, send me a screenshot of the modal or the size_guides columns.
//
// Table styling (.size-guide__*) is added in product.css (plan item 028).

import { h, setSafeHTML } from '../core/dom.js';
import { openModal } from './modal.js';

const MAX_ROWS = 60;
const MAX_COLUMNS = 12;

function cellText(value) {
  return value === null || value === undefined ? '' : String(value);
}

/** Turn the different table shapes into { columns: string[], rows: string[][] } or null. */
function normalizeTable(guide) {
  if (!guide || typeof guide !== 'object') return null;
  let source = guide.table || guide.chart || guide.data || null;
  if (!source && (guide.columns || guide.rows)) source = { columns: guide.columns, rows: guide.rows };
  if (Array.isArray(source)) source = { rows: source };
  if (!source || !Array.isArray(source.rows) || source.rows.length === 0) return null;

  const rawRows = source.rows.slice(0, MAX_ROWS);
  let columns = Array.isArray(source.columns) ? source.columns.map(cellText) : [];
  let rows;

  if (rawRows.every((r) => Array.isArray(r))) {
    rows = rawRows.map((r) => r.map(cellText));
    if (columns.length === 0) {
      columns = rows[0];
      rows = rows.slice(1);
    }
  } else if (rawRows.every((r) => r && typeof r === 'object')) {
    if (columns.length === 0) {
      const keys = [];
      for (const r of rawRows) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
      columns = keys;
    }
    const keys = Array.isArray(source.columns) ? source.columns : columns;
    rows = rawRows.map((r) => keys.map((k) => cellText(r[k])));
  } else {
    return null;
  }

  columns = columns.slice(0, MAX_COLUMNS);
  rows = rows.map((r) => r.slice(0, MAX_COLUMNS));
  if (columns.length === 0 || rows.length === 0) return null;
  return { columns, rows };
}

function buildTable(table, caption) {
  const head = h('tr', {}, table.columns.map((c) => h('th', { scope: 'col' }, c)));
  const body = table.rows.map((row) =>
    h(
      'tr',
      {},
      row.map((cell, i) => (i === 0 ? h('th', { scope: 'row' }, cell) : h('td', {}, cell))),
    ),
  );
  return h('div', { class: 'size-guide__table-wrap', tabindex: '0', role: 'region', 'aria-label': caption }, [
    h('table', { class: 'size-guide__table' }, [
      h('caption', { class: 'c-sr-only' }, caption),
      h('thead', {}, head),
      h('tbody', {}, body),
    ]),
  ]);
}

function buildNotes(guide) {
  const wrap = h('div', { class: 'size-guide__notes' });
  if (typeof guide.body_html === 'string' && guide.body_html.trim()) {
    setSafeHTML(wrap, guide.body_html);
    return wrap;
  }
  const text = guide.notes || guide.description || guide.body_text;
  if (typeof text !== 'string' || !text.trim()) return null;
  for (const para of text.split(/\n{2,}/)) {
    if (para.trim()) wrap.append(h('p', {}, para.trim()));
  }
  return wrap;
}

/** True when there is something worth showing (use it to hide the "Size guide" link). */
export function hasSizeGuide(guide) {
  if (!guide || typeof guide !== 'object') return false;
  return Boolean(normalizeTable(guide) || buildNotes(guide)?.childNodes.length);
}

/**
 * Open the size guide in a modal.
 * @param {object|null} guide product.size_guide
 * @param {{ onClose?: Function }} [options]
 * @returns the openModal handle, or null when there is nothing to show
 */
export function openSizeGuide(guide, options = {}) {
  if (!hasSizeGuide(guide)) return null;
  const title = cellText(guide.title || guide.name) || 'Size guide';
  const content = h('div', { class: 'size-guide' });

  const table = normalizeTable(guide);
  if (table) content.append(buildTable(table, title));
  const notes = buildNotes(guide);
  if (notes && notes.childNodes.length) content.append(notes);

  return openModal({
    title,
    content,
    size: 'lg',
    onClose: options.onClose,
  });
}

// END OF FILE
