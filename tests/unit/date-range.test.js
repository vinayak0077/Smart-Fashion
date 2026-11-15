// @path: tests/unit/date-range.test.js
import { describe, expect, it } from 'vitest';
import { dayCount, previousPeriod, resolvePreset, validateCustomRange } from '../../src/admin/lib/date-range.js';

// 10 Nov 2026, 23:30 UTC is already 11 Nov 05:00 in India.
const lateUtc = new Date('2026-11-10T23:30:00Z');
const noon = new Date('2026-11-10T06:00:00Z');

describe('date-range', () => {
  it('uses the Indian calendar day, not the UTC day', () => {
    expect(resolvePreset('today', lateUtc)).toEqual({ from: '2026-11-11', to: '2026-11-11' });
    expect(resolvePreset('today', noon)).toEqual({ from: '2026-11-10', to: '2026-11-10' });
  });

  it('builds the presets with inclusive ends', () => {
    expect(resolvePreset('last_7_days', noon)).toEqual({ from: '2026-11-04', to: '2026-11-10' });
    expect(resolvePreset('last_30_days', noon)).toEqual({ from: '2026-10-12', to: '2026-11-10' });
    expect(resolvePreset('this_month', noon)).toEqual({ from: '2026-11-01', to: '2026-11-10' });
    expect(resolvePreset('last_month', noon)).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(resolvePreset('last_month', new Date('2027-01-15T06:00:00Z'))).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolvePreset('custom', noon)).toBeNull();
    expect(resolvePreset('nonsense', noon)).toBeNull();
  });

  it('counts days and finds the previous period of the same length', () => {
    expect(dayCount({ from: '2026-11-04', to: '2026-11-10' })).toBe(7);
    expect(previousPeriod({ from: '2026-11-04', to: '2026-11-10' })).toEqual({ from: '2026-10-28', to: '2026-11-03' });
    expect(previousPeriod({ from: 'bad', to: '2026-11-10' })).toBeNull();
    expect(dayCount(null)).toBe(0);
  });

  it('validates a custom range', () => {
    expect(validateCustomRange('2026-11-01', '2026-11-05', noon)).toEqual({ ok: true, range: { from: '2026-11-01', to: '2026-11-05' } });
    expect(validateCustomRange('2026-11-05', '2026-11-01', noon).ok).toBe(false);
    expect(validateCustomRange('2026-11-01', '2026-11-30', noon).ok).toBe(false);
    expect(validateCustomRange('2025-01-01', '2026-11-10', noon).ok).toBe(false);
    expect(validateCustomRange('2026-02-30', '2026-03-01', noon).ok).toBe(false);
    expect(validateCustomRange('', '', noon).ok).toBe(false);
  });
});

// END OF FILE
