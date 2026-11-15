// @path: tests/unit/table-state.test.js
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  createTableState,
  fromSearchParams,
  normalizePageSize,
  pageCount,
  pageWindow,
  setFilter,
  setPage,
  setPageSize,
  toQuery,
  toSearchParams,
  toggleAll,
  toggleRow,
  toggleSort,
} from '../../src/admin/lib/table-state.js';

describe('table-state', () => {
  it('uses 25 rows by default and never more than 100', () => {
    expect(createTableState().pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(normalizePageSize(500)).toBe(MAX_PAGE_SIZE);
    expect(normalizePageSize('abc')).toBe(DEFAULT_PAGE_SIZE);
    expect(normalizePageSize(0)).toBe(DEFAULT_PAGE_SIZE);
    expect(normalizePageSize(50)).toBe(50);
  });

  it('sorting flips direction on the same field and returns to page 1', () => {
    let s = setPage(createTableState(), 4);
    s = toggleSort(s, 'created_at');
    expect([s.sortBy, s.sortDir, s.page]).toEqual(['created_at', 'asc', 1]);
    s = toggleSort(s, 'created_at');
    expect(s.sortDir).toBe('desc');
    s = toggleSort(s, 'total');
    expect([s.sortBy, s.sortDir]).toEqual(['total', 'asc']);
  });

  it('changing a filter resets the page and clears the selection; empty filters are not sent', () => {
    let s = toggleRow(setPage(createTableState(), 3), 'a');
    s = setFilter(s, 'status', 'paid');
    s = setFilter(s, 'payment', '');
    expect(s.page).toBe(1);
    expect(s.selected).toEqual([]);
    expect(toQuery(s).filters).toEqual({ status: 'paid' });
  });

  it('selects and clears rows on the current page', () => {
    let s = toggleAll(createTableState(), ['a', 'b']);
    expect(s.selected).toEqual(['a', 'b']);
    s = toggleRow(s, 'a');
    expect(s.selected).toEqual(['b']);
    s = toggleAll(s, ['a', 'b']);
    expect(s.selected).toEqual(['a', 'b']);
    s = toggleAll(s, ['a', 'b']);
    expect(s.selected).toEqual([]);
    expect(toggleAll(createTableState(), []).selected).toEqual([]);
  });

  it('changing page or page size drops the selection', () => {
    const s = toggleRow(createTableState(), 'a');
    expect(setPage(s, 2).selected).toEqual([]);
    expect(setPageSize(s, 50)).toMatchObject({ pageSize: 50, page: 1, selected: [] });
  });

  it('counts pages and builds a numbered window with gaps', () => {
    expect(pageCount(0, 25)).toBe(0);
    expect(pageCount(26, 25)).toBe(2);
    expect(pageWindow(1, 0)).toEqual([]);
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(10, 20)).toEqual([1, null, 8, 9, 10, 11, 12, null, 20]);
  });

  it('round-trips through URL parameters and ignores unknown filters', () => {
    const s = setFilter(toggleSort(setPage(createTableState({ search: 'shirt' }), 2), 'name'), 'status', 'draft');
    const params = toSearchParams(setPage(s, 2));
    const back = fromSearchParams(new URLSearchParams(`${params}&f_evil=1`), ['status']);
    expect(back).toMatchObject({ page: 2, sortBy: 'name', sortDir: 'asc', search: 'shirt', filters: { status: 'draft' } });
    expect(back.filters.evil).toBeUndefined();
    expect(toSearchParams(createTableState()).toString()).toBe('');
  });
});

// END OF FILE
