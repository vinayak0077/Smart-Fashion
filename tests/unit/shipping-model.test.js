// @path: tests/unit/shipping-model.test.js
import { describe, it, expect } from 'vitest';
import {
  parseRupees, minorToRupees, formatRupees, formatDays, validateZone, validateRate,
  validateCodCharge, describeRate, sortRates
} from '../../src/admin/lib/shipping-model.js';

describe('money text', () => {
  it('reads rupees as paise', () => {
    expect(parseRupees('49')).toBe(4900);
    expect(parseRupees('₹1,299.5')).toBe(129950);
    expect(parseRupees('Rs 0')).toBe(0);
  });
  it('refuses bad amounts', () => {
    expect(parseRupees('')).toBeNull();
    expect(parseRupees('-5')).toBeNull();
    expect(parseRupees('1.234')).toBeNull();
    expect(parseRupees('abc')).toBeNull();
  });
  it('shows paise as rupees', () => {
    expect(minorToRupees(4900)).toBe('49');
    expect(minorToRupees(4950)).toBe('49.50');
    expect(formatRupees(129900)).toBe('₹1,299');
    expect(formatRupees(12345600)).toBe('₹1,23,456');
  });
  it('words days', () => {
    expect(formatDays(3, 5)).toBe('3-5 days');
    expect(formatDays(2, 2)).toBe('2 days');
    expect(formatDays(1, 1)).toBe('1 day');
    expect(formatDays(0, 0)).toBe('Same day');
  });
});

describe('zone form', () => {
  it('accepts a name and states', () => {
    const r = validateZone({ name: '  Metro   cities ', states: 'delhi, Maharashtra\nDelhi' });
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({ name: 'Metro cities', states: ['Delhi', 'Maharashtra'], is_default: false, is_active: true });
  });
  it('refuses a short name, no states and an unknown state', () => {
    expect(validateZone({ name: 'A', states: ['Goa'] }).errors.name).toBeTruthy();
    expect(validateZone({ name: 'Rest', states: [] }).errors.states).toBeTruthy();
    expect(validateZone({ name: 'Rest', states: ['Atlantis'] }).errors.states).toBeTruthy();
  });
  it('lets the default zone have no states but stay on', () => {
    expect(validateZone({ name: 'Rest of India', is_default: true }).ok).toBe(true);
    expect(validateZone({ name: 'Rest of India', is_default: true, is_active: false }).errors.is_active).toBeTruthy();
  });
});

describe('rate form', () => {
  const good = { zone_id: 'z1', method: 'Standard', charge: '49', free_above: '999', min_days: '3', max_days: '5' };
  it('builds a payload in paise', () => {
    const r = validateRate(good);
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({
      zone_id: 'z1', method: 'standard', label: 'Standard', charge_minor: 4900,
      free_above_minor: 99900, min_days: 3, max_days: 5, is_active: true
    });
  });
  it('allows no free level', () => {
    expect(validateRate({ ...good, free_above: '' }).value.free_above_minor).toBeNull();
  });
  it('refuses a missing zone, bad method, bad money and day order', () => {
    expect(validateRate({ ...good, zone_id: '' }).errors.zone_id).toBeTruthy();
    expect(validateRate({ ...good, method: '9x' }).errors.method).toBeTruthy();
    expect(validateRate({ ...good, method: 'overnight' }).errors.method).toBeTruthy();
    expect(validateRate({ ...good, charge: 'free' }).errors.charge).toBeTruthy();
    expect(validateRate({ ...good, free_above: '0' }).errors.free_above).toBeTruthy();
    expect(validateRate({ ...good, min_days: '5', max_days: '3' }).errors.max_days).toBeTruthy();
    expect(validateRate({ ...good, max_days: '99' }).errors.max_days).toBeTruthy();
  });
});

describe('cod charge and wording', () => {
  it('checks the cod charge', () => {
    expect(validateCodCharge({ cod_charge: '49' }).value.cod_charge_minor).toBe(4900);
    expect(validateCodCharge({ cod_charge: 'x' }).ok).toBe(false);
  });
  it('describes a rate', () => {
    const text = describeRate({ method: 'standard', charge_minor: 4900, free_above_minor: 99900, min_days: 3, max_days: 5, is_active: true });
    expect(text).toBe('Standard: ₹49, free for goods of ₹999 or more, delivered in 3-5 days');
    expect(describeRate({ method: 'express', charge_minor: 0, min_days: 1, max_days: 2, is_active: false })).toBe('Express: Free, delivered in 1-2 days, switched off');
  });
  it('sorts standard before express', () => {
    const out = sortRates([{ zone_id: 'a', method: 'express' }, { zone_id: 'a', method: 'standard' }], () => 'A');
    expect(out.map((r) => r.method)).toEqual(['standard', 'express']);
  });
});
// END OF FILE
