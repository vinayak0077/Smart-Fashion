// @path: src/admin/lib/table-state.js
/**
 * table-state.js (PLAN_P7 001): pure state for admin data tables (PART 7 section 1, D33).
 * Server-side pagination, sort, filter, search and bulk selection. No DOM, no network: the data-table component
 * and the admin services read the plain objects returned here. Every function returns a NEW object.
 * Admin tables: numbered pagination, default 25 rows, maximum 100 (D33).
 */
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** A whole page size between 1 and MAX_PAGE_SIZE; anything else becomes the default. */
export function normalizePageSize(value) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(n, MAX_PAGE_SIZE);
}

function positiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n >= 1 ? n : fallback;
}

/** @param {{ page?: number, pageSize?: number, sortBy?: string|null, sortDir?: 'asc'|'desc', search?: string, filters?: object }} [init] */
export function createTableState(init = {}) {
  return {
    page: positiveInt(init.page, 1),
    pageSize: normalizePageSize(init.pageSize),
    sortBy: init.sortBy || null,
    sortDir: init.sortDir === 'desc' ? 'desc' : 'asc',
    search: typeof init.search === 'string' ? init.search.trim() : '',
    filters: { ...(init.filters || {}) },
    selected: [],
  };
}

function hasValue(value) {
  return value !== undefined && value !== null && String(value).trim() !== '';
}

/** The filter values that are actually set (empty ones are dropped). */
export function activeFilters(state) {
  const out = {};
  for (const [key, value] of Object.entries(state.filters)) {
    if (hasValue(value)) out[key] = value;
  }
  return out;
}

/** What an admin service receives. Selection is not part of the query. */
export function toQuery(state) {
  return {
    page: state.page,
    pageSize: state.pageSize,
    sortBy: state.sortBy,
    sortDir: state.sortDir,
    search: state.search,
    filters: activeFilters(state),
  };
}

export function setPage(state, page) {
  return { ...state, page: positiveInt(page, 1), selected: [] };
}

export function setPageSize(state, pageSize) {
  return { ...state, pageSize: normalizePageSize(pageSize), page: 1, selected: [] };
}

/** Same field: flip direction. New field: ascending. Always back to page 1. */
export function toggleSort(state, field) {
  if (!field) return state;
  const sortDir = state.sortBy === field && state.sortDir === 'asc' ? 'desc' : 'asc';
  return { ...state, sortBy: field, sortDir, page: 1, selected: [] };
}

export function setSearch(state, search) {
  return { ...state, search: String(search ?? '').trim(), page: 1, selected: [] };
}

export function setFilter(state, key, value) {
  return { ...state, filters: { ...state.filters, [key]: value }, page: 1, selected: [] };
}

export function clearFilters(state) {
  return { ...state, filters: {}, search: '', page: 1, selected: [] };
}

export function toggleRow(state, id) {
  const selected = state.selected.includes(id) ? state.selected.filter((x) => x !== id) : [...state.selected, id];
  return { ...state, selected };
}

/** Select every id on the current page, or clear them when all are already selected. */
export function toggleAll(state, pageIds) {
  const all = pageIds.length > 0 && pageIds.every((id) => state.selected.includes(id));
  return { ...state, selected: all ? [] : [...pageIds] };
}

export function clearSelection(state) {
  return { ...state, selected: [] };
}

export function pageCount(total, pageSize) {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.ceil(total / normalizePageSize(pageSize));
}

/** Numbered pagination: first, last, and two pages either side of the current one; null marks a gap. */
export function pageWindow(page, pages) {
  if (pages <= 0) return [];
  const keep = new Set([1, pages]);
  for (let p = page - 2; p <= page + 2; p += 1) {
    if (p >= 1 && p <= pages) keep.add(p);
  }
  const sorted = [...keep].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push(null);
    out.push(p);
  });
  return out;
}

/** Shareable URL parameters: only values that differ from the defaults are written. */
export function toSearchParams(state) {
  const params = new URLSearchParams();
  if (state.page > 1) params.set('page', String(state.page));
  if (state.pageSize !== DEFAULT_PAGE_SIZE) params.set('size', String(state.pageSize));
  if (state.sortBy) {
    params.set('sort', state.sortBy);
    params.set('dir', state.sortDir);
  }
  if (state.search) params.set('q', state.search);
  for (const [key, value] of Object.entries(activeFilters(state))) params.set(`f_${key}`, String(value));
  return params;
}

/** The reverse of toSearchParams. Only filter keys listed in allowedFilters are accepted. */
export function fromSearchParams(params, allowedFilters = []) {
  const filters = {};
  for (const key of allowedFilters) {
    const value = params.get(`f_${key}`);
    if (hasValue(value)) filters[key] = value;
  }
  return createTableState({
    page: params.get('page'),
    pageSize: params.get('size'),
    sortBy: params.get('sort'),
    sortDir: params.get('dir'),
    search: params.get('q') || '',
    filters,
  });
}

// END OF FILE
