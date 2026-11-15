// @path: tests/unit/settings-model.test.js
import { describe, it, expect } from 'vitest';
import {
  SETTINGS_SECTIONS, ALL_KEYS, READ_ONLY_FACTS, getField, isKnownKey, getSection,
  rupeesTextToPaise, paiseToRupeesText, parseLinksText, linksToText,
  validateField, toFormValue, displayValue, buildSectionChanges
} from '../../src/admin/lib/settings-model.js';

describe('settings list', () => {
  it('has unique keys and every field has label, scope and type', () => {
    expect(new Set(ALL_KEYS).size).toBe(ALL_KEYS.length);
    for (const s of SETTINGS_SECTIONS) for (const f of s.fields) {
      expect(f.label).toBeTruthy();
      expect(['public', 'private']).toContain(f.scope);
      expect(f.type).toBeTruthy();
    }
  });
  it('never lists a secret-looking key', () => {
    for (const k of ALL_KEYS) expect(k).not.toMatch(/secret|api_key|password|token|webhook/);
  });
  it('knows keys and sections', () => {
    expect(isKnownKey('store_name')).toBe(true);
    expect(isKnownKey('razorpay_key_secret')).toBe(false);
    expect(isKnownKey('cod_charge_minor')).toBe(false); // lives on the Shipping page
    expect(getField('return_window_days').type).toBe('int');
    expect(getSection('seo').id).toBe('seo');
    expect(READ_ONLY_FACTS.length).toBeGreaterThan(3);
  });
});

describe('money', () => {
  it('converts rupees text to paise', () => {
    expect(rupeesTextToPaise('49')).toBe(4900);
    expect(rupeesTextToPaise('49.5')).toBe(4950);
    expect(rupeesTextToPaise('1,000.25')).toBe(100025);
    expect(rupeesTextToPaise('0')).toBe(0);
    expect(rupeesTextToPaise('-1')).toBeNull();
    expect(rupeesTextToPaise('1.234')).toBeNull();
    expect(rupeesTextToPaise('abc')).toBeNull();
    expect(rupeesTextToPaise('1000001')).toBeNull();
  });
  it('converts paise back to text', () => {
    expect(paiseToRupeesText(4900)).toBe('49');
    expect(paiseToRupeesText(4905)).toBe('49.05');
    expect(paiseToRupeesText(-5)).toBe('');
    expect(paiseToRupeesText(1.5)).toBe('');
  });
});

describe('social links', () => {
  it('parses good lines and round-trips', () => {
    const r = parseLinksText('Instagram | https://instagram.com/smartfashion\nFacebook|https://facebook.com/sf');
    expect(r.ok).toBe(true);
    expect(r.value).toHaveLength(2);
    expect(linksToText(r.value)).toBe('Instagram | https://instagram.com/smartfashion\nFacebook | https://facebook.com/sf');
  });
  it('refuses http, missing label, too many', () => {
    expect(parseLinksText('X | http://x.com').ok).toBe(false);
    expect(parseLinksText('https://x.com').ok).toBe(false);
    expect(parseLinksText('| https://x.com').ok).toBe(false);
    const nine = Array.from({ length: 9 }, (_, i) => `L${i} | https://x${i}.com`).join('\n');
    expect(parseLinksText(nine).ok).toBe(false);
  });
  it('handles empty and bad input', () => {
    expect(parseLinksText('').value).toEqual([]);
    expect(linksToText(null)).toBe('');
  });
});

const RUPEES = { key: 'x', type: 'rupees', label: 'Amount' };

describe('validateField', () => {
  const f = (k) => getField(k);
  it('required and optional text', () => {
    expect(validateField(f('store_name'), '  ').ok).toBe(false);
    expect(validateField(f('store_name'), ' Smart Fashion ')).toEqual({ ok: true, value: 'Smart Fashion' });
    expect(validateField(f('store_tagline'), '')).toEqual({ ok: true, value: null });
    expect(validateField(f('store_name'), 'x'.repeat(81)).ok).toBe(false);
    expect(validateField(f('store_tagline'), 'a\nb').ok).toBe(false);
  });
  it('email, phone, gstin', () => {
    expect(validateField(f('seller_support_email'), 'a@b.in').ok).toBe(true);
    expect(validateField(f('seller_support_email'), 'nope').ok).toBe(false);
    expect(validateField(f('seller_support_phone'), '+91 98765 43210').ok).toBe(true);
    expect(validateField(f('seller_support_phone'), '12').ok).toBe(false);
    expect(validateField(f('seller_gstin'), '22aaaaa0000a1z5').value).toBe('22AAAAA0000A1Z5');
    expect(validateField(f('seller_gstin'), '123').ok).toBe(false);
  });
  it('urls and paths', () => {
    expect(validateField(f('logo_url'), '/logo.svg').ok).toBe(true);
    expect(validateField(f('logo_url'), 'https://cdn.example.com/l.png').ok).toBe(true);
    expect(validateField(f('logo_url'), 'http://cdn.example.com/l.png').ok).toBe(false);
    expect(validateField(f('logo_url'), '//evil.com/x').ok).toBe(false);
    expect(validateField(f('logo_url'), 'javascript:alert(1)').ok).toBe(false);
  });
  it('whole numbers with limits', () => {
    expect(validateField(f('return_window_days'), '7').value).toBe(7);
    expect(validateField(f('return_window_days'), '0').value).toBe(0);
    expect(validateField(f('return_window_days'), '366').ok).toBe(false);
    expect(validateField(f('return_window_days'), '1.5').ok).toBe(false);
    expect(validateField(f('stock_reservation_minutes'), '0').ok).toBe(false);
    expect(validateField(f('stock_reservation_minutes'), '1440').ok).toBe(true);
  });
  it('rupees become paise; empty means not set', () => {
    expect(validateField(RUPEES, '49').value).toBe(4900);
    expect(validateField(RUPEES, '0').value).toBe(0);
    expect(validateField(RUPEES, '').value).toBeNull();
    expect(validateField(RUPEES, '-5').ok).toBe(false);
  });
  it('booleans', () => {
    expect(validateField(f('cod_needs_staff_confirmation'), 'true').value).toBe(true);
    expect(validateField(f('cod_needs_staff_confirmation'), false).value).toBe(false);
    expect(validateField(f('cod_needs_staff_confirmation'), 'maybe').ok).toBe(false);
  });
  it('markdown length and unknown field', () => {
    expect(validateField(f('product_returns_info_md'), 'x'.repeat(5001)).ok).toBe(false);
    expect(validateField(null, 'x').ok).toBe(false);
  });
});

describe('form and display values', () => {
  it('shows stored values and defaults', () => {
    expect(toFormValue(RUPEES, 4950)).toBe('49.50');
    expect(toFormValue(RUPEES, null)).toBe('');
    expect(toFormValue(getField('cod_needs_staff_confirmation'), undefined)).toBe('false');
    expect(toFormValue(getField('cod_needs_staff_confirmation'), true)).toBe('true');
    expect(toFormValue(getField('social_links'), [{ label: 'A', url: 'https://a.com' }])).toBe('A | https://a.com');
    expect(displayValue(RUPEES, 4900)).toBe('₹49');
    expect(displayValue(getField('store_name'), null)).toBe('Not set');
    expect(displayValue(getField('cod_needs_staff_confirmation'), true)).toBe('On');
  });
});

describe('buildSectionChanges', () => {
  const orders = getSection('orders');
  const stored = { return_window_days: { value: 7, version: 3 }, new_arrivals_days: { value: 30, version: 1 } };
  it('returns only changed fields with their loaded version', () => {
    const r = buildSectionChanges(orders, stored, { return_window_days: '10', new_arrivals_days: '30', stock_reservation_minutes: '30' });
    expect(r.errors).toEqual({});
    expect(r.changes).toEqual([
      { key: 'return_window_days', scope: 'public', value: 10, expected_version: 3 },
      { key: 'stock_reservation_minutes', scope: 'private', value: 30, expected_version: null }
    ]);
  });
  it('reports errors per key and skips them', () => {
    const r = buildSectionChanges(orders, stored, { return_window_days: 'abc' });
    expect(r.changes).toEqual([]);
    expect(r.errors.return_window_days).toBeTruthy();
  });
  it('writes nothing when nothing changed', () => {
    expect(buildSectionChanges(orders, stored, { return_window_days: '7' }).changes).toEqual([]);
  });
  it('does not save an unset switch that still shows its default', () => {
    const pay = getSection('payments');
    expect(buildSectionChanges(pay, {}, { cod_needs_staff_confirmation: 'false' }).changes).toEqual([]);
    expect(buildSectionChanges(pay, {}, { cod_needs_staff_confirmation: 'true' }).changes).toHaveLength(1);
  });
  it('can clear a stored optional value', () => {
    const store = getSection('store');
    const r = buildSectionChanges(store, { store_tagline: { value: 'Hi', version: 2 } }, { store_tagline: '' });
    expect(r.changes).toEqual([{ key: 'store_tagline', scope: 'public', value: null, expected_version: 2 }]);
  });
});
// END OF FILE
