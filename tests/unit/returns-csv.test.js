// @path: tests/unit/returns-csv.test.js
import { describe, expect, it } from 'vitest';
import { RETURN_CSV_COLUMNS, returnsCsv, rupees, safeCell } from '../../src/admin/lib/returns-csv.js';

describe('returns-csv', () => {
  it('turns paise into rupees', () => {
    expect(rupees(49905)).toBe('499.05');
    expect(rupees(5)).toBe('0.05');
    expect(rupees(null)).toBe('');
    expect(rupees(undefined)).toBe('');
    expect(rupees('abc')).toBe('');
  });
  it('blocks spreadsheet formulas and quotes special text', () => {
    expect(safeCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(safeCell('@x')).toBe("'@x");
    expect(safeCell('a,b')).toBe('"a,b"');
    expect(safeCell('say "hi"')).toBe('"say ""hi"""');
    expect(safeCell(null)).toBe('');
  });
  it('writes a header and one line per row', () => {
    const text = returnsCsv([
      { order_number: 'SF-1', created_at: '2026-11-11T00:00:00Z', customer_name: '=Evil', contact_email: 'a@b.c', request_type: 'return', status: 'approved', reason_code: 'wrong_size', item_count: 2, requested_amount_minor: 49900, approved_amount_minor: null },
    ]);
    const lines = text.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(RETURN_CSV_COLUMNS.join(','));
    expect(lines[1]).toContain("'=Evil");
    expect(lines[1]).toContain('Return,Approved');
    expect(lines[1]).toContain('499.00');
  });
  it('writes only the header for no rows', () => {
    expect(returnsCsv([]).trim()).toBe(RETURN_CSV_COLUMNS.join(','));
    expect(returnsCsv(undefined).trim()).toBe(RETURN_CSV_COLUMNS.join(','));
  });
});

// END OF FILE
