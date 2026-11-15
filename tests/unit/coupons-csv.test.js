// @path: tests/unit/coupons-csv.test.js
import { describe, it, expect } from 'vitest';
import { couponsCsv, safeCell, rupees, indiaDate, COUPON_CSV_COLUMNS } from '../../src/admin/lib/coupons-csv.js';

const NOW = new Date('2026-11-11T06:00:00Z');

describe('coupons csv', () => {
  it('safeCell defuses formulas and quotes commas', () => {
    expect(safeCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(safeCell('a,b')).toBe('"a,b"');
    expect(safeCell(null)).toBe('');
  });
  it('rupees and india date', () => {
    expect(rupees(129950)).toBe('1299.50');
    expect(rupees(null)).toBe('');
    expect(indiaDate('2026-11-12T05:00:00Z')).toBe('2026-11-12 10:30');
  });
  it('writes header and one row', () => {
    const csv = couponsCsv(
      [
        {
          code: 'DIWALI10',
          description: '=bad',
          type: 'percent',
          percent: 10,
          min_order_minor: 99900,
          max_discount_minor: 50000,
          usage_limit: 100,
          used_count: 4,
          is_active: true,
          first_order_only: true,
        },
      ],
      NOW,
    );
    const lines = csv.trim().split('\r\n');
    expect(lines[0].split(',').length).toBe(COUPON_CSV_COLUMNS.length);
    expect(lines[1]).toContain('DIWALI10');
    expect(lines[1]).toContain("'=bad");
    expect(lines[1]).toContain('10%');
    expect(lines[1]).toContain('Active');
  });
  it('empty list gives only the header', () => {
    expect(couponsCsv([], NOW).trim().split('\r\n').length).toBe(1);
  });
});
// END OF FILE
