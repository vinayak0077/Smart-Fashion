// tests/unit/cart-view-state.test.js
import { describe, it, expect } from 'vitest';
import {
  couponMessage,
  couponStatus,
  lineNotice,
  maxQuantityForLine,
  checkoutBlockers,
  blockerMessage,
  shippingRow,
  taxRow,
  priceChangesByVariant,
  priceChangeMessage,
  COUPON_MESSAGES,
} from '../../src/pages/lib/cart-view-state.js';

const line = (over = {}) => ({
  variant_id: 'v1',
  unit_price_minor: 129900,
  quantity: 1,
  available_quantity: 5,
  issues: [],
  ...over,
});

describe('coupon text', () => {
  it('has a friendly message for every code', () => {
    for (const code of Object.keys(COUPON_MESSAGES)) expect(couponMessage(code).length).toBeGreaterThan(5);
    expect(couponMessage('COUPON_EXPIRED')).toBe('That code has expired.');
  });
  it('falls back for unknown or missing codes', () => {
    expect(couponMessage('SOMETHING_NEW')).toBe('This code could not be applied.');
    expect(couponMessage(undefined)).toBe('This code could not be applied.');
    expect(couponMessage('toString')).toBe('This code could not be applied.');
  });
  it('describes the coupon in a quote', () => {
    expect(couponStatus({ coupon: null })).toEqual({ state: 'none' });
    expect(couponStatus(null)).toEqual({ state: 'none' });
    expect(couponStatus({ coupon: { code: 'SAVE10', valid: true, discount_minor: 5000 } })).toEqual({
      state: 'applied',
      code: 'SAVE10',
      discountMinor: 5000,
    });
    const r = couponStatus({ coupon: { code: 'OLD', valid: false, error_code: 'COUPON_EXPIRED' } });
    expect(r.state).toBe('rejected');
    expect(r.message).toBe('That code has expired.');
  });
});

describe('lineNotice', () => {
  it('returns null for a healthy line', () => {
    expect(lineNotice(line())).toBeNull();
    expect(lineNotice({})).toBeNull();
  });
  it('unavailable beats other issues', () => {
    const n = lineNotice(line({ issues: ['out_of_stock', 'unavailable'] }));
    expect(n.code).toBe('unavailable');
    expect(n.blocking).toBe(true);
    expect(n.maxQuantity).toBe(0);
  });
  it('out of stock, and zero available counts as out of stock', () => {
    expect(lineNotice(line({ issues: ['out_of_stock'], available_quantity: 0 })).code).toBe('out_of_stock');
    expect(lineNotice(line({ issues: ['insufficient_stock'], available_quantity: 0 })).code).toBe('out_of_stock');
  });
  it('insufficient stock says how many are left', () => {
    const n = lineNotice(line({ issues: ['insufficient_stock'], available_quantity: 2, quantity: 4 }));
    expect(n.code).toBe('insufficient_stock');
    expect(n.message).toContain('Only 2 available');
    expect(n.maxQuantity).toBe(2);
  });
  it('accepts issue objects and blocks on unknown issues', () => {
    expect(lineNotice(line({ issues: [{ code: 'unavailable' }] })).code).toBe('unavailable');
    const n = lineNotice(line({ issues: ['price_changed'] }));
    expect(n.blocking).toBe(true);
  });
});

describe('maxQuantityForLine', () => {
  it('uses available stock, at least 1, at most 100', () => {
    expect(maxQuantityForLine(line({ available_quantity: 3 }))).toBe(3);
    expect(maxQuantityForLine(line({ available_quantity: 0 }))).toBe(1);
    expect(maxQuantityForLine(line({ available_quantity: 500 }))).toBe(100);
    expect(maxQuantityForLine({})).toBe(100);
  });
});

describe('checkoutBlockers', () => {
  it('blocks an empty or missing quote', () => {
    expect(checkoutBlockers(null)).toEqual({ blocked: true, reasons: ['empty_cart'] });
    expect(checkoutBlockers({ lines: [] }).blocked).toBe(true);
  });
  it('blocks on any line issue', () => {
    const r = checkoutBlockers({ lines: [line(), line({ variant_id: 'v2', issues: ['out_of_stock'] })] });
    expect(r).toEqual({ blocked: true, reasons: ['line_issues'] });
    expect(blockerMessage(r.reasons)).toContain('Fix the items');
  });
  it('blocks on owner setup issues', () => {
    const r = checkoutBlockers({ lines: [line()], setup_issues: ['seller_state_not_set'] });
    expect(r.reasons).toEqual(['setup_issues']);
    expect(blockerMessage(r.reasons)).toContain('not available right now');
  });
  it('lets a clean cart through', () => {
    expect(checkoutBlockers({ lines: [line()], setup_issues: [] })).toEqual({ blocked: false, reasons: [] });
    expect(blockerMessage([])).toBe('');
  });
});

describe('shippingRow and taxRow', () => {
  const quote = {
    shipping: { serviceable: true, charge_minor: 9900, estimated_min_days: 3, estimated_max_days: 5, reason: null },
    tax: { total_minor: 6186 },
  };
  it('is pending without a valid PIN', () => {
    expect(shippingRow(quote, undefined)).toEqual({ kind: 'pending' });
    expect(shippingRow(quote, '12345')).toEqual({ kind: 'pending' });
    expect(taxRow(quote, '')).toEqual({ kind: 'pending' });
  });
  it('shows charge, free and days with a PIN', () => {
    expect(shippingRow(quote, '141401')).toEqual({ kind: 'charge', amountMinor: 9900, minDays: 3, maxDays: 5 });
    const free = { shipping: { ...quote.shipping, charge_minor: 0 } };
    expect(shippingRow(free, '141401').kind).toBe('free');
    expect(taxRow(quote, '141401')).toEqual({ kind: 'included', amountMinor: 6186 });
  });
  it('explains an unserviceable PIN', () => {
    const q = { shipping: { serviceable: false, charge_minor: 0, reason: 'not_serviceable' } };
    const r = shippingRow(q, '999999');
    expect(r.kind).toBe('unserviceable');
    expect(r.message).toContain('do not deliver');
    expect(shippingRow({ shipping: { serviceable: false, reason: 'pincode_required' } }, '141401').kind).toBe('pending');
  });
});

describe('price changes', () => {
  it('reads the changes the cart service reports', () => {
    const quote = {
      price_changes: [
        { variant_id: 'v1', from_minor: 100000, to_minor: 90000 },
        { variant_id: 'bad', from_minor: 'x', to_minor: 1 },
      ],
    };
    const map = priceChangesByVariant(quote);
    expect(map.size).toBe(1);
    expect(map.get('v1')).toEqual({ from_minor: 100000, to_minor: 90000 });
    expect(priceChangesByVariant(null).size).toBe(0);
    expect(priceChangesByVariant({}).size).toBe(0);
  });
  it('writes a sentence with the caller formatter', () => {
    const fmt = (m) => `Rs ${m / 100}`;
    expect(priceChangeMessage({ from_minor: 100000, to_minor: 90000 }, fmt)).toBe('The price went down from Rs 1000 to Rs 900.');
    expect(priceChangeMessage({ from_minor: 90000, to_minor: 100000 }, fmt)).toBe('The price went up from Rs 900 to Rs 1000.');
  });
});

// END OF FILE
