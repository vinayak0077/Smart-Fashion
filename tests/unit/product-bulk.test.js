// @path: tests/unit/product-bulk.test.js
import { describe, expect, it } from 'vitest';
import { changeByBp, discountedMinor, percentToBp, planBulk, validateBulk } from '../../src/admin/lib/product-bulk.js';

const CAT = '22222222-2222-4222-8222-222222222222';

describe('percent maths', () => {
  it('reads percents as basis points', () => {
    expect(percentToBp('10')).toBe(1000);
    expect(percentToBp('-5.5')).toBe(-550);
    expect(percentToBp('0.05')).toBe(5);
    expect(percentToBp('abc')).toBeNull();
    expect(percentToBp('1.234')).toBeNull();
  });
  it('rounds to the nearest paisa', () => {
    expect(changeByBp(100000, 1000)).toBe(110000);
    expect(changeByBp(99999, 1000)).toBe(109999);
    expect(changeByBp(100000, -2500)).toBe(75000);
    expect(discountedMinor(129900, 2000)).toBe(103920);
    expect(discountedMinor(1, 5000)).toBe(1);
  });
});

describe('validateBulk', () => {
  it('needs a known action and a sensible count', () => {
    expect(validateBulk('nope', {}, 1).ok).toBe(false);
    expect(validateBulk('archive', {}, 0).ok).toBe(false);
    expect(validateBulk('archive', {}, 201).ok).toBe(false);
    expect(validateBulk('archive', {}, 3).ok).toBe(true);
  });
  it('checks the parameters', () => {
    expect(validateBulk('change_category', {}, 1).ok).toBe(false);
    expect(validateBulk('change_category', { category_id: CAT }, 1).value.category_id).toBe(CAT);
    expect(validateBulk('price_percent', { percent: '0' }, 1).ok).toBe(false);
    expect(validateBulk('price_percent', { percent: '-95' }, 1).ok).toBe(false);
    expect(validateBulk('price_percent', { percent: '10' }, 1).value.percent_bp).toBe(1000);
    expect(validateBulk('discount_percent', { percent: '20' }, 1).ok).toBe(false);
    const sale = { percent: '20', sale_start: '2026-12-01T10:00', sale_end: '2026-12-05T10:00' };
    expect(validateBulk('discount_percent', sale, 1).value.percent_bp).toBe(2000);
    expect(validateBulk('discount_percent', { ...sale, sale_end: '2026-11-01T10:00' }, 1).ok).toBe(false);
    expect(validateBulk('discount_percent', { ...sale, percent: '95' }, 1).ok).toBe(false);
  });
});

describe('planBulk', () => {
  const rows = [
    { id: 'a', status: 'draft', base_price_minor: 100000 },
    { id: 'b', status: 'published', base_price_minor: 100000, sale_price_minor: 90000 },
    { id: 'c', status: 'archived', base_price_minor: 100000 },
    { id: 'd', status: 'draft', base_price_minor: 100000, deleted_at: '2026-01-01' },
  ];
  it('skips what cannot change and says why', () => {
    const publish = planBulk('publish', rows);
    expect(publish.apply.map((r) => r.id)).toEqual(['a']);
    expect(publish.skipped.map((r) => r.id)).toEqual(['b', 'c', 'd']);
    expect(planBulk('restore', rows).apply.map((r) => r.id)).toEqual(['c']);
    expect(planBulk('unpublish', rows).apply.map((r) => r.id)).toEqual(['b']);
    expect(planBulk('archive', rows).apply.map((r) => r.id)).toEqual(['a', 'b']);
    expect(planBulk('clear_discount', rows).apply.map((r) => r.id)).toEqual(['b']);
  });
  it('plans price changes in paise', () => {
    const up = planBulk('price_percent', rows, { percent_bp: 1000 });
    expect(up.apply.find((r) => r.id === 'a').newBase).toBe(110000);
    const down = planBulk('price_percent', rows, { percent_bp: -2000 });
    expect(down.skipped.find((r) => r.id === 'b').reason).toBeTruthy();
    const sale = planBulk('discount_percent', rows, { percent_bp: 2000 });
    expect(sale.apply.find((r) => r.id === 'a').newSale).toBe(80000);
  });
});

// END OF FILE
