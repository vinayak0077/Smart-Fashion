import { describe, expect, it } from 'vitest';
import {
  buildBuyNowValue,
  checkoutErrorAdvice,
  cleanAddress,
  blockerText,
  paymentOptions,
  parseBuyNow,
  placeOrderBlockers,
  validateAddress,
  validateContact,
} from '../../src/pages/lib/checkout-state.js';

const goodQuote = () => ({
  lines: [{ variant_id: 'v1', issues: [] }],
  coupon: null,
  shipping: { serviceable: true, reason: null, cod_available: true },
  setup_issues: [],
});
const ready = (extra = {}) => ({
  quote: goodQuote(),
  contactValid: true,
  addressValid: true,
  paymentMethod: 'online',
  codConfirmed: false,
  termsAccepted: true,
  ...extra,
});
const goodAddress = { full_name: 'Asha Rao', phone: '98765 43210', line1: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' };

describe('parseBuyNow', () => {
  it('reads variant and quantity', () => {
    expect(parseBuyNow('abcd1234-ef:2')).toEqual({ variant_id: 'abcd1234-ef', quantity: 2 });
  });
  it('refuses missing or malformed values', () => {
    for (const bad of [undefined, null, '', 'abc', 'abcd1234:0', 'abcd1234:101', 'abcd1234:-1', 'abcd1234:1.5', 'abcd1234:2:3', 'a b c d e f g h:1', 'short:1', 'abcd1234:x']) {
      expect(parseBuyNow(bad)).toBeNull();
    }
  });
  it('builds the same value back', () => {
    expect(buildBuyNowValue('abcd1234-ef', 3)).toBe('abcd1234-ef:3');
    expect(buildBuyNowValue('x', 3)).toBeNull();
  });
});

describe('validateContact', () => {
  it('signed-in customers need nothing', () => {
    expect(validateContact({ signedIn: true }).valid).toBe(true);
  });
  it('guests need a valid email', () => {
    expect(validateContact({ email: '' }).errors.email).toBeTruthy();
    expect(validateContact({ email: 'nope' }).errors.email).toBeTruthy();
    expect(validateContact({ email: 'a@b.co' }).valid).toBe(true);
  });
});

describe('validateAddress / cleanAddress', () => {
  it('accepts a good address', () => {
    expect(validateAddress(goodAddress)).toEqual({ valid: true, errors: {} });
  });
  it('reports each missing field once', () => {
    const { valid, errors } = validateAddress({});
    expect(valid).toBe(false);
    expect(Object.keys(errors).sort()).toEqual(['city', 'full_name', 'line1', 'phone', 'pincode', 'state']);
  });
  it('rejects a bad phone and PIN', () => {
    const { errors } = validateAddress({ ...goodAddress, phone: '123', pincode: '012345' });
    expect(errors.phone).toBeTruthy();
    expect(errors.pincode).toBeTruthy();
  });
  it('cleans text and drops empty optional fields', () => {
    const out = cleanAddress({ ...goodAddress, full_name: '  Asha Rao ', line2: '  ', landmark: ' Near park ' });
    expect(out.full_name).toBe('Asha Rao');
    expect(out.phone).toBe('9876543210');
    expect('line2' in out).toBe(false);
    expect(out.landmark).toBe('Near park');
  });
});

describe('paymentOptions', () => {
  it('always offers online; COD waits for a PIN', () => {
    const [online, cod] = paymentOptions(null, { pincodeKnown: false });
    expect(online.available).toBe(true);
    expect(cod.available).toBe(false);
  });
  it('COD follows the server flag', () => {
    expect(paymentOptions(goodQuote(), { pincodeKnown: true })[1].available).toBe(true);
    const q = goodQuote();
    q.shipping = { serviceable: false, reason: 'cod_not_available', cod_available: false };
    expect(paymentOptions(q, { pincodeKnown: true })[1].available).toBe(false);
  });
  it('a missing flag never turns COD on', () => {
    const q = goodQuote();
    delete q.shipping.cod_available;
    expect(paymentOptions(q, { pincodeKnown: true })[1].available).toBe(false);
  });
});

describe('placeOrderBlockers', () => {
  it('is empty when everything is ready', () => {
    expect(placeOrderBlockers(ready())).toEqual([]);
  });
  it('blocks an empty cart straight away', () => {
    expect(placeOrderBlockers(ready({ quote: null }))).toEqual(['empty']);
    expect(placeOrderBlockers(ready({ quote: { ...goodQuote(), lines: [] } }))).toEqual(['empty']);
  });
  it('blocks setup problems, line issues and bad coupons', () => {
    const q = goodQuote();
    q.setup_issues = ['shipping_not_configured'];
    q.lines[0].issues = ['out_of_stock'];
    q.coupon = { code: 'X', valid: false };
    const codes = placeOrderBlockers(ready({ quote: q }));
    expect(codes).toEqual(expect.arrayContaining(['setup', 'line_issues', 'coupon']));
  });
  it('blocks an unserviceable PIN only once the address is complete', () => {
    const q = goodQuote();
    q.shipping.serviceable = false;
    expect(placeOrderBlockers(ready({ quote: q }))).toContain('not_serviceable');
    expect(placeOrderBlockers(ready({ quote: q, addressValid: false }))).toEqual(['address']);
  });
  it('needs a payment method, a COD confirmation and the terms', () => {
    expect(placeOrderBlockers(ready({ paymentMethod: '' }))).toEqual(['payment']);
    expect(placeOrderBlockers(ready({ paymentMethod: 'cod' }))).toEqual(['cod_confirm']);
    expect(placeOrderBlockers(ready({ paymentMethod: 'cod', codConfirmed: true }))).toEqual([]);
    expect(placeOrderBlockers(ready({ termsAccepted: false }))).toEqual(['terms']);
  });
  it('blocks while busy or expired', () => {
    expect(placeOrderBlockers(ready({ busy: true }))).toEqual(['busy']);
    expect(placeOrderBlockers(ready({ expired: true }))).toEqual(['expired']);
  });
  it('every code has a sentence', () => {
    for (const code of ['empty', 'setup', 'line_issues', 'contact', 'address', 'not_serviceable', 'coupon', 'payment', 'cod_confirm', 'terms', 'expired', 'busy']) {
      expect(blockerText(code).length).toBeGreaterThan(5);
    }
  });
});

describe('checkoutErrorAdvice', () => {
  it('maps codes to a next step', () => {
    expect(checkoutErrorAdvice({ code: 'OUT_OF_STOCK', details: { variant_id: 'v9' } })).toMatchObject({ action: 'review_cart', variantId: 'v9' });
    expect(checkoutErrorAdvice({ code: 'PRICE_CHANGED' }).action).toBe('review_cart');
    expect(checkoutErrorAdvice({ code: 'VALIDATION_FAILED', message: 'Bad PIN' })).toMatchObject({ action: 'fix_form', message: 'Bad PIN' });
    expect(checkoutErrorAdvice({ code: 'RESERVATION_EXPIRED' }).action).toBe('restart');
    expect(checkoutErrorAdvice({ code: 'AUTH_REQUIRED' }).action).toBe('sign_in');
    expect(checkoutErrorAdvice({ code: 'COUPON_EXPIRED' }).action).toBe('fix_form');
    expect(checkoutErrorAdvice({ code: 'NETWORK' }).action).toBe('retry');
    expect(checkoutErrorAdvice(undefined).action).toBe('retry');
  });
});

// END OF FILE
