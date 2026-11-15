// @path: tests/unit/orders-csv.test.js
import { describe, it, expect } from 'vitest';
import { ordersCsv, rupees, safeCell, ORDER_CSV_COLUMNS } from '../../src/admin/lib/orders-csv.js';

describe('orders-csv', () => {
  it('turns paise into rupees without floats', () => {
    expect(rupees(129950)).toBe('1299.50');
    expect(rupees(5)).toBe('0.05');
    expect(rupees(-250)).toBe('-2.50');
    expect(rupees('x')).toBe('');
  });
  it('makes cells safe', () => {
    expect(safeCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(safeCell('a,b')).toBe('"a,b"');
    expect(safeCell('say "hi"')).toBe('"say ""hi"""');
    expect(safeCell(null)).toBe('');
  });
  it('writes header and rows', () => {
    const csv = ordersCsv([{ order_number: 'SF-100001', customer_name: '=cmd', total_minor: 234800, order_status: 'confirmed', payment_status: 'unpaid', payment_method: 'cod' }]);
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0].split(',')).toHaveLength(ORDER_CSV_COLUMNS.length);
    expect(lines[1]).toContain("'=cmd");
    expect(lines[1]).toContain('2348.00');
    expect(lines[1]).toContain('Confirmed');
  });
  it('handles no rows', () => {
    expect(ordersCsv([]).trim().split('\r\n')).toHaveLength(1);
  });
});

// END OF FILE
