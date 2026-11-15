// @path: tests/unit/coupon-model.test.js
import { describe, it, expect } from 'vitest';
import {
  couponState,
  parseRupees,
  istLocalToIso,
  isoToIstLocal,
  validateCoupon,
  couponSummary,
  couponWarnings,
  usageWords,
  canDelete,
  canChangeCode,
  cleanFilter,
  cleanSortField,
  canManageCoupons,
  formFromRow,
} from '../../src/admin/lib/coupon-model.js';

const NOW = new Date('2026-11-11T06:00:00Z');
const good = {
  code: ' diwali10 ',
  description: '',
  type: 'percent',
  percent: '10',
  min_order: '999',
  max_discount: '500',
  starts_at: '',
  ends_at: '',
  usage_limit: '100',
  per_user_limit: '1',
};

describe('couponState', () => {
  it('disabled wins', () => expect(couponState({ is_active: false }, NOW)).toBe('disabled'));
  it('scheduled before start', () =>
    expect(couponState({ is_active: true, starts_at: '2026-12-01T00:00:00Z' }, NOW)).toBe('scheduled'));
  it('expired when end is now or past', () => {
    expect(couponState({ is_active: true, ends_at: '2026-11-11T06:00:00Z' }, NOW)).toBe('expired');
    expect(couponState({ is_active: true, ends_at: '2026-11-01T00:00:00Z' }, NOW)).toBe('expired');
  });
  it('starting exactly now is active', () =>
    expect(couponState({ is_active: true, starts_at: '2026-11-11T06:00:00Z' }, NOW)).toBe('active'));
  it('used up', () => expect(couponState({ is_active: true, usage_limit: 5, used_count: 5 }, NOW)).toBe('used_up'));
  it('active', () => expect(couponState({ is_active: true, usage_limit: 5, used_count: 4 }, NOW)).toBe('active'));
});

describe('parseRupees', () => {
  it('parses', () => {
    expect(parseRupees('1,299.50')).toBe(129950);
    expect(parseRupees('999')).toBe(99900);
    expect(parseRupees('0.5')).toBe(50);
  });
  it('refuses bad input', () => {
    expect(parseRupees('1.234')).toBeNull();
    expect(parseRupees('-5')).toBeNull();
    expect(parseRupees('abc')).toBeNull();
    expect(parseRupees('')).toBeNull();
  });
});

describe('India time', () => {
  it('converts both ways', () => {
    expect(istLocalToIso('2026-11-12T10:30')).toBe('2026-11-12T05:00:00.000Z');
    expect(isoToIstLocal('2026-11-12T05:00:00.000Z')).toBe('2026-11-12T10:30');
  });
  it('refuses overflow and junk', () => {
    expect(istLocalToIso('2026-02-31T10:00')).toBeNull();
    expect(istLocalToIso('nope')).toBeNull();
    expect(istLocalToIso('')).toBeNull();
  });
});

describe('validateCoupon', () => {
  it('accepts a good percent coupon and upper-cases the code', () => {
    const r = validateCoupon(good);
    expect(r.ok).toBe(true);
    expect(r.value.code).toBe('DIWALI10');
    expect(r.value.min_order_minor).toBe(99900);
    expect(r.value.max_discount_minor).toBe(50000);
  });
  it('accepts a fixed coupon', () => {
    const r = validateCoupon({ code: 'FLAT200', type: 'fixed', amount: '200' });
    expect(r.ok).toBe(true);
    expect(r.value.amount_minor).toBe(20000);
  });
  it('refuses bad code, percent, amount', () => {
    expect(validateCoupon({ ...good, code: 'a b' }).errors.code).toBeTruthy();
    expect(validateCoupon({ ...good, code: 'ab' }).errors.code).toBeTruthy();
    expect(validateCoupon({ ...good, percent: '0' }).errors.percent).toBeTruthy();
    expect(validateCoupon({ ...good, percent: '101' }).errors.percent).toBeTruthy();
    expect(validateCoupon({ code: 'ABC', type: 'fixed', amount: '0.5' }).errors.amount).toBeTruthy();
    expect(validateCoupon({ code: 'ABC' }).errors.type).toBeTruthy();
  });
  it('percent may have 2 decimals', () => {
    expect(validateCoupon({ ...good, percent: '12.5' }).value.percent).toBe(12.5);
    expect(validateCoupon({ ...good, percent: '12.555' }).errors.percent).toBeTruthy();
  });
  it('maximum discount only for percent', () => {
    expect(validateCoupon({ code: 'ABC', type: 'fixed', amount: '100', max_discount: '50' }).errors.max_discount).toBeTruthy();
  });
  it('end must be after start', () => {
    const r = validateCoupon({ ...good, starts_at: '2026-11-12T10:00', ends_at: '2026-11-12T09:00' });
    expect(r.errors.ends_at).toBeTruthy();
  });
  it('limits', () => {
    expect(validateCoupon({ ...good, usage_limit: '0' }).errors.usage_limit).toBeTruthy();
    expect(validateCoupon({ ...good, usage_limit: '2', per_user_limit: '3' }).errors.per_user_limit).toBeTruthy();
  });
});

describe('summary and warnings', () => {
  it('writes plain words', () => {
    const s = couponSummary(validateCoupon(good).value);
    expect(s).toContain('10% off');
    expect(s).toContain('up to Rs 500');
    expect(s).toContain('Rs 999');
    expect(s).toContain('100 times in total');
  });
  it('warns about an open-ended coupon', () => {
    const v = validateCoupon({ code: 'OPEN', type: 'percent', percent: '60' }).value;
    const w = couponWarnings(v, NOW).join(' ');
    expect(w).toContain('never stops');
    expect(w).toContain('maximum discount');
  });
});

describe('small helpers', () => {
  it('usage words and delete rules', () => {
    expect(usageWords(3, 10)).toBe('3 of 10 used');
    expect(usageWords(3, null)).toBe('3 used (no limit)');
    expect(canDelete({ used_count: 0 })).toBe(true);
    expect(canDelete({ used_count: 1 })).toBe(false);
    expect(canChangeCode({ used_count: 2 })).toBe(false);
  });
  it('clean filter, sort, permission', () => {
    expect(cleanFilter('zzz')).toBe('all');
    expect(cleanSortField('code')).toBe('code');
    expect(cleanSortField('x')).toBe('created_at');
    expect(canManageCoupons(['coupons.manage'])).toBe(true);
    expect(canManageCoupons([])).toBe(false);
  });
  it('form round trip', () => {
    const v = validateCoupon(good).value;
    const f = formFromRow({ ...v, used_count: 0 });
    expect(validateCoupon(f).value).toEqual(v);
  });
});
// END OF FILE
