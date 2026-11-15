import { describe, it, expect } from 'vitest';
import {
  DEFAULT_SORT,
  parseListingState,
  buildQueryString,
  countActiveFilters,
  hasActiveFilters,
  clearFilters,
  withFilters,
  withSort,
  toggleValue,
  toServiceQuery,
  defaultState,
} from '../../src/pages/lib/listing-state.js';

describe('parseListingState', () => {
  it('gives defaults for an empty query', () => {
    const s = parseListingState('');
    expect(s.sort).toBe(DEFAULT_SORT);
    expect(s.page).toBe(1);
    expect(s.q).toBe('');
    expect(hasActiveFilters(s)).toBe(false);
  });

  it('reads every key, with or without the leading ?', () => {
    const s = parseListingState('?sort=price_asc&size=S,M&color=black,navy-blue&fit=Slim&min=500&max=2500&stock=1&page=3&q=linen+shirt');
    expect(s.sort).toBe('price_asc');
    expect(s.filters.size).toEqual(['S', 'M']);
    expect(s.filters.color).toEqual(['black', 'navy-blue']);
    expect(s.filters.fit).toEqual(['Slim']);
    expect(s.filters.priceMin).toBe(50000);
    expect(s.filters.priceMax).toBe(250000);
    expect(s.filters.inStock).toBe(true);
    expect(s.page).toBe(3);
    expect(s.q).toBe('linen shirt');
    expect(parseListingState('sort=newest').sort).toBe('newest');
  });

  it('accepts URLSearchParams', () => {
    expect(parseListingState(new URLSearchParams('size=L')).filters.size).toEqual(['L']);
  });

  it('drops invalid values instead of failing', () => {
    const s = parseListingState('sort=hacked&page=-2&min=abc&max=1e9&color=Bad Color!&size=<script>&stock=yes');
    expect(s.sort).toBe(DEFAULT_SORT);
    expect(s.page).toBe(1);
    expect(s.filters.priceMin).toBeNull();
    expect(s.filters.priceMax).toBeNull();
    expect(s.filters.color).toEqual([]);
    expect(s.filters.size).toEqual([]);
    expect(s.filters.inStock).toBe(false);
  });

  it('removes duplicates and caps the page number', () => {
    expect(parseListingState('size=S,S,M,S').filters.size).toEqual(['S', 'M']);
    expect(parseListingState('page=99999').page).toBe(100);
    expect(parseListingState('page=2.5').page).toBe(1);
  });

  it('swaps min and max when they are the wrong way round', () => {
    const s = parseListingState('min=3000&max=1000');
    expect(s.filters.priceMin).toBe(100000);
    expect(s.filters.priceMax).toBe(300000);
  });

  it('limits q to 100 characters and tidies spaces', () => {
    expect(parseListingState(`q=${'a'.repeat(300)}`).q).toHaveLength(100);
    expect(parseListingState('q=%20%20a%20%20%20b%20').q).toBe('a b');
  });
});

describe('buildQueryString', () => {
  it('is empty for the default state', () => {
    expect(buildQueryString(defaultState())).toBe('');
  });

  it('round-trips a full state', () => {
    const qs = 'q=shirt&sort=price_desc&size=S,M&color=black&fit=Slim&min=500&max=2500&stock=1&page=2';
    expect(buildQueryString(parseListingState(qs))).toBe(qs);
  });

  it('gives the same URL whatever order the keys came in', () => {
    const a = buildQueryString(parseListingState('stock=1&size=M&sort=newest'));
    const b = buildQueryString(parseListingState('sort=newest&size=M&stock=1'));
    expect(a).toBe(b);
    expect(a).toBe('sort=newest&size=M&stock=1');
  });

  it('leaves out page 1 and the default sort', () => {
    const s = { ...defaultState(), sort: 'featured', page: 1 };
    expect(buildQueryString(s)).toBe('');
  });

  it('encodes unsafe characters in q', () => {
    const qs = buildQueryString({ ...defaultState(), q: 'a&b=c' });
    expect(qs).toBe('q=a%26b%3Dc');
    expect(parseListingState(qs).q).toBe('a&b=c');
  });
});

describe('state changes', () => {
  const base = parseListingState('size=S&color=black&page=4&sort=newest');

  it('counts filter groups (price counts once; sort and page do not count)', () => {
    expect(countActiveFilters(base)).toBe(2);
    expect(countActiveFilters(parseListingState('min=1&max=9&stock=1'))).toBe(2);
    expect(countActiveFilters(parseListingState('sort=newest&page=3'))).toBe(0);
  });

  it('clearFilters keeps sort and q, resets page', () => {
    const s = clearFilters({ ...base, q: 'shirt' });
    expect(hasActiveFilters(s)).toBe(false);
    expect(s.sort).toBe('newest');
    expect(s.q).toBe('shirt');
    expect(s.page).toBe(1);
  });

  it('changing a filter or the sort goes back to page 1', () => {
    expect(withFilters(base, { inStock: true }).page).toBe(1);
    expect(withSort(base, 'rating').page).toBe(1);
    expect(withSort(base, 'nonsense').sort).toBe(DEFAULT_SORT);
  });

  it('toggleValue adds, then removes, without changing the original', () => {
    const added = toggleValue(base, 'size', 'M');
    expect(added.filters.size).toEqual(['S', 'M']);
    expect(toggleValue(added, 'size', 'S').filters.size).toEqual(['M']);
    expect(base.filters.size).toEqual(['S']);
  });
});

describe('toServiceQuery', () => {
  it('builds the productService.listProducts argument and adds the page scope', () => {
    const s = parseListingState('size=S,M&min=500&stock=1&sort=price_asc&page=2');
    const q = toServiceQuery(s, { category: 'shirts' });
    expect(q).toEqual({
      filters: { category: 'shirts', size: ['S', 'M'], priceMin: 50000, inStock: true },
      sort: 'price_asc',
      page: 2,
    });
  });

  it('can ask for a specific page (load more fetches 1..N)', () => {
    expect(toServiceQuery(parseListingState('page=3'), {}, 1).page).toBe(1);
  });

  it('copies lists so the state cannot be changed by the service', () => {
    const s = parseListingState('size=S');
    toServiceQuery(s).filters.size.push('XL');
    expect(s.filters.size).toEqual(['S']);
  });
});

// END OF FILE
