/**
 * wishlist-view.js (PLAN_P4 file 018): pure helpers for the wishlist page. No DOM, no network.
 * Works on product cards (ProductSummary). Prices are integer paise (price_minor).
 * Category filter is left out on purpose: wishlistService.list() returns cards without categories.
 */
export const WISHLIST_SORTS = Object.freeze(['recent', 'price_asc', 'price_desc']);

/** Unknown sort values fall back to "recent". */
export function cleanSort(sort) {
  return WISHLIST_SORTS.includes(sort) ? sort : 'recent';
}

const price = (card) => (Number.isFinite(card?.price_minor) ? card.price_minor : 0);

/**
 * "recent" keeps the order given (the service returns newest first). Ties keep their order.
 * @param {object[]} cards
 * @param {string} sort
 */
export function sortCards(cards, sort) {
  const list = Array.isArray(cards) ? [...cards] : [];
  const kind = cleanSort(sort);
  if (kind === 'price_asc') return list.sort((a, b) => price(a) - price(b));
  if (kind === 'price_desc') return list.sort((a, b) => price(b) - price(a));
  return list;
}

/**
 * @param {object[]} cards
 * @param {{ priceMin?: number|null, priceMax?: number|null, inStock?: boolean }} [filters]
 */
export function filterCards(cards, filters = {}) {
  const { priceMin, priceMax, inStock } = filters ?? {};
  return (Array.isArray(cards) ? cards : []).filter((card) => {
    if (Number.isFinite(priceMin) && price(card) < priceMin) return false;
    if (Number.isFinite(priceMax) && price(card) > priceMax) return false;
    if (inStock === true && card?.in_stock === false) return false;
    return true;
  });
}

/** Filter first, then sort. */
export function applyView(cards, { sort = 'recent', filters = {} } = {}) {
  return sortCards(filterCards(cards, filters), sort);
}

/** @returns {{ min: number|null, max: number|null }} lowest and highest price in paise */
export function priceBounds(cards) {
  const prices = (Array.isArray(cards) ? cards : []).map(price);
  return prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : { min: null, max: null };
}

/** Saved product ids that have no card any more (product removed or hidden). Each id once, order kept. */
export function missingIds(ids, cards) {
  const have = new Set((Array.isArray(cards) ? cards : []).map((c) => c?.id));
  const seen = new Set();
  const out = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    if (typeof id === 'string' && id && !have.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** True when filters are narrowing the list. */
export function hasActiveFilters(filters = {}) {
  return Number.isFinite(filters?.priceMin) || Number.isFinite(filters?.priceMax) || filters?.inStock === true;
}

// END OF FILE
