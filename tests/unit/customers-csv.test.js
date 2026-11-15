// @path: tests/unit/customers-csv.test.js
import { describe, it, expect } from 'vitest';
import {
  CUSTOMER_CSV_COLUMNS,
  rupees,
  safeCell,
  indiaDate,
  customersCsv,
} from '../../src/admin/lib/customers-csv.js';

describe('rupees', () => {
  it('formats minor units', () => {
    expect(rupees(234800)).toBe('2348.00');
    expect(rupees(5)).toBe('0.05');
    expect(rupees('x')).toBe('');
  });
});

describe('safeCell', () => {
  it('blocks spreadsheet formulas', () => {
    expect(safeCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(safeCell('@cmd')).toBe("'@cmd");
    expect(safeCell('-1+2')).toBe("'-1+2");
  });
  it('quotes commas, quotes and new lines', () => {
    expect(safeCell('Asha, K')).toBe('"Asha, K"');
    expect(safeCell('say "hi"')).toBe('"say ""hi"""');
    expect(safeCell('a\nb')).toBe('"a\nb"');
  });
  it('turns empty values into nothing', () => {
    expect(safeCell(null)).toBe('');
    expect(safeCell(undefined)).toBe('');
    expect(safeCell(0)).toBe('0');
  });
});

describe('indiaDate', () => {
  it('moves late UTC evenings to the next India day', () => {
    expect(indiaDate('2026-11-10T20:00:00Z')).toBe('2026-11-11');
    expect(indiaDate('2026-11-10T10:00:00Z')).toBe('2026-11-10');
    expect(indiaDate('bad')).toBe('');
    expect(indiaDate(null)).toBe('');
  });
});

describe('customersCsv', () => {
  it('writes a header and one line per customer', () => {
    const csv = customersCsv([
      {
        name: '=HYPERLINK("x")',
        email: 'a@b.in',
        phone: '',
        created_at: '2026-11-10T10:00:00Z',
        account_status: 'disabled',
        order_count: 3,
        lifetime_value_minor: 234800,
        last_order_at: null,
      },
    ]);
    const lines = csv.trim().split('\r\n');
    expect(lines.length).toBe(2);
    expect(lines[0].split(',').length).toBe(CUSTOMER_CSV_COLUMNS.length);
    expect(lines[1]).toBe(`"'=HYPERLINK(""x"")",a@b.in,,2026-11-10,Disabled,3,2348.00,`);
  });
  it('handles no rows', () => {
    expect(customersCsv([]).trim().split('\r\n').length).toBe(1);
    expect(customersCsv(null).trim().split('\r\n').length).toBe(1);
  });
});
// END OF FILE
