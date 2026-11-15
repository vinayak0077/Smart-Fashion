/** wishlist-view tests (PLAN_P4 file 019). */
import { describe, expect, it } from 'vitest';
import { applyView, cleanSort, filterCards, hasActiveFilters, missingIds, priceBounds, sortCards } from '../../src/pages/lib/wishlist-view.js';

const A = { id: 'a', price_minor: 30000, in_stock: true };
const B = { id: 'b', price_minor: 10000, in_stock: false };
const C = { id: 'c', price_minor: 20000, in_stock: true };
const ids = (list) => list.map((c) => c.id);

describe('sortCards', () => {
  it('recent keeps the given order', () => expect(ids(sortCards([A, B, C], 'recent'))).toEqual(['a', 'b', 'c']));
  it('price_asc and price_desc', () => {
    expect(ids(sortCards([A, B, C], 'price_asc'))).toEqual(['b', 'c', 'a']);
    expect(ids(sortCards([A, B, C], 'price_desc'))).toEqual(['a', 'c', 'b']);
  });
  it('unknown sort means recent, and the input is not changed', () => {
    const input = [A, B, C];
    expect(cleanSort('nope')).toBe('recent');
    expect(ids(sortCards(input, 'nope'))).toEqual(['a', 'b', 'c']);
    sortCards(input, 'price_asc');
    expect(ids(input)).toEqual(['a', 'b', 'c']);
  });
  it('bad input gives an empty list', () => expect(sortCards(null, 'price_asc')).toEqual([]));
});

describe('filterCards', () => {
  it('price range includes the edges', () => {
    expect(ids(filterCards([A, B, C], { priceMin: 20000, priceMax: 30000 }))).toEqual(['a', 'c']);
  });
  it('inStock hides sold-out cards only', () => expect(ids(filterCards([A, B, C], { inStock: true }))).toEqual(['a', 'c']));
  it('no filters keeps everything', () => expect(ids(filterCards([A, B, C]))).toEqual(['a', 'b', 'c']));
});

describe('applyView', () => {
  it('filters then sorts', () => {
    expect(ids(applyView([A, B, C], { sort: 'price_asc', filters: { inStock: true } }))).toEqual(['c', 'a']);
  });
});

describe('priceBounds, missingIds, hasActiveFilters', () => {
  it('priceBounds', () => {
    expect(priceBounds([A, B, C])).toEqual({ min: 10000, max: 30000 });
    expect(priceBounds([])).toEqual({ min: null, max: null });
  });
  it('missingIds lists saved ids with no card, once each', () => {
    expect(missingIds(['a', 'x', 'x', 'c', 'y', ''], [A, C])).toEqual(['x', 'y']);
  });
  it('hasActiveFilters', () => {
    expect(hasActiveFilters({})).toBe(false);
    expect(hasActiveFilters({ priceMax: 5 })).toBe(true);
    expect(hasActiveFilters({ inStock: true })).toBe(true);
  });
});

// END OF FILE
