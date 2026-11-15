/**
 * Listing state <-> query string (D28, D33). Pure functions: no DOM, no network.
 *
 * URL keys:  sort=price_asc  size=S,M  color=black,navy  fit=slim  min=500  max=2500  stock=1  page=2  q=shirt
 * - min and max are in whole rupees in the URL (easy to read and share); the state keeps them in minor units (paise).
 * - page=N means "show products up to page N" (load more); the page module fetches pages 1..N.
 * - Anything invalid is dropped, so a hand-edited URL can never break the page.
 */

export const DEFAULT_SORT = 'featured';
// Same list as SORTS in product-service.js (kept here so this file stays free of DOM and Supabase imports).
export const LISTING_SORTS = Object.freeze(['featured', 'newest', 'price_asc', 'price_desc', 'rating']);

export const MINOR_PER_MAJOR = 100;
const MAX_PAGE = 100;
const MAX_VALUES = 20;
const MAX_Q = 100;

const SIZE_RE = /^[A-Za-z0-9 .+\-/]{1,20}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIT_RE = /^[A-Za-z0-9 -]{1,30}$/;

/** @typedef {{ size: string[], color: string[], fit: string[], priceMin: number|null, priceMax: number|null, inStock: boolean }} ListingFilters */
/** @typedef {{ filters: ListingFilters, sort: string, page: number, q: string }} ListingState */

/** @returns {ListingFilters} */
export function emptyFilters() {
  return { size: [], color: [], fit: [], priceMin: null, priceMax: null, inStock: false };
}

/** @returns {ListingState} */
export function defaultState() {
  return { filters: emptyFilters(), sort: DEFAULT_SORT, page: 1, q: '' };
}

function toParams(search) {
  if (search instanceof URLSearchParams) return search;
  const text = typeof search === 'string' ? search : '';
  return new URLSearchParams(text.startsWith('?') ? text.slice(1) : text);
}

/** "S,M,S" -> ['S','M'] keeping only values that pass the test. */
function parseList(raw, test) {
  if (typeof raw !== 'string' || !raw) return [];
  const out = [];
  for (const part of raw.split(',')) {
    const v = part.trim();
    if (v && test.test(v) && !out.includes(v)) out.push(v);
    if (out.length >= MAX_VALUES) break;
  }
  return out;
}

/** Whole rupees from the URL -> paise. Returns null when missing or invalid. */
function parseMoney(raw) {
  if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw.trim())) return null;
  return Number(raw.trim()) * MINOR_PER_MAJOR;
}

/**
 * @param {string|URLSearchParams} search  e.g. location.search
 * @returns {ListingState}
 */
export function parseListingState(search) {
  const p = toParams(search);
  const state = defaultState();

  const sort = p.get('sort');
  if (sort && LISTING_SORTS.includes(sort)) state.sort = sort;

  const page = Number(p.get('page'));
  if (Number.isInteger(page) && page >= 1) state.page = Math.min(page, MAX_PAGE);

  state.filters.size = parseList(p.get('size') ?? '', SIZE_RE);
  state.filters.color = parseList(p.get('color') ?? '', SLUG_RE);
  state.filters.fit = parseList(p.get('fit') ?? '', FIT_RE);

  let min = parseMoney(p.get('min') ?? '');
  let max = parseMoney(p.get('max') ?? '');
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  state.filters.priceMin = min;
  state.filters.priceMax = max;

  state.filters.inStock = p.get('stock') === '1';

  const q = p.get('q');
  state.q = typeof q === 'string' ? q.trim().replace(/\s+/g, ' ').slice(0, MAX_Q) : '';
  return state;
}

/**
 * Canonical query string without the leading "?". Defaults are left out, so the same state always gives the same URL.
 * @param {ListingState} state
 * @returns {string}
 */
export function buildQueryString(state) {
  const s = state ?? defaultState();
  const f = s.filters ?? emptyFilters();
  const p = new URLSearchParams();
  if (s.q) p.set('q', s.q);
  if (s.sort && s.sort !== DEFAULT_SORT && LISTING_SORTS.includes(s.sort)) p.set('sort', s.sort);
  if (f.size?.length) p.set('size', f.size.join(','));
  if (f.color?.length) p.set('color', f.color.join(','));
  if (f.fit?.length) p.set('fit', f.fit.join(','));
  if (Number.isFinite(f.priceMin)) p.set('min', String(Math.floor(f.priceMin / MINOR_PER_MAJOR)));
  if (Number.isFinite(f.priceMax)) p.set('max', String(Math.ceil(f.priceMax / MINOR_PER_MAJOR)));
  if (f.inStock) p.set('stock', '1');
  if (Number.isInteger(s.page) && s.page > 1) p.set('page', String(s.page));
  return p.toString().replace(/%2C/g, ',');
}

/** Number of filter groups in use (price counts as one). Sort, page and q are not filters. */
export function countActiveFilters(state) {
  const f = state?.filters ?? emptyFilters();
  let n = 0;
  if (f.size?.length) n += 1;
  if (f.color?.length) n += 1;
  if (f.fit?.length) n += 1;
  if (Number.isFinite(f.priceMin) || Number.isFinite(f.priceMax)) n += 1;
  if (f.inStock) n += 1;
  return n;
}

export function hasActiveFilters(state) {
  return countActiveFilters(state) > 0;
}

/** Removes every filter, keeps sort and q, goes back to page 1. */
export function clearFilters(state) {
  return { ...(state ?? defaultState()), filters: emptyFilters(), page: 1 };
}

/** Changing a filter or the sort always restarts at page 1. */
export function withFilters(state, patch) {
  return { ...state, filters: { ...state.filters, ...patch }, page: 1 };
}

export function withSort(state, sort) {
  return { ...state, sort: LISTING_SORTS.includes(sort) ? sort : DEFAULT_SORT, page: 1 };
}

/** Adds a value to a list filter when it is missing, removes it when present (checkboxes). */
export function toggleValue(state, key, value) {
  const list = state.filters[key] ?? [];
  const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  return withFilters(state, { [key]: next });
}

/**
 * Turns state into the argument of productService.listProducts for ONE page.
 * @param {ListingState} state
 * @param {{ category?: string, collection?: string }} [scope]
 * @param {number} [page] defaults to state.page
 */
export function toServiceQuery(state, scope = {}, page = state.page) {
  const f = state.filters;
  const filters = {};
  if (scope.category) filters.category = scope.category;
  if (scope.collection) filters.collection = scope.collection;
  if (f.size.length) filters.size = [...f.size];
  if (f.color.length) filters.color = [...f.color];
  if (f.fit.length) filters.fit = [...f.fit];
  if (Number.isFinite(f.priceMin)) filters.priceMin = f.priceMin;
  if (Number.isFinite(f.priceMax)) filters.priceMax = f.priceMax;
  if (f.inStock) filters.inStock = true;
  return { filters, sort: state.sort, page };
}

// END OF FILE
