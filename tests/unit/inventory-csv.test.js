// @path: tests/unit/inventory-csv.test.js
import { describe, expect, it } from 'vitest';
import { COLUMNS, inventoryCsv } from '../../src/admin/lib/inventory-csv.js';

describe('inventoryCsv', () => {
  it('writes a header and one line per size with available and status', () => {
    const text = inventoryCsv([{ product_name: 'Linen shirt', color: 'Navy', size: 'M', sku: 'SF-1', on_hand: 10, reserved: 4, low_stock_threshold: 6 }]);
    const lines = text.trim().split('\r\n');
    expect(lines[0]).toBe(COLUMNS.join(','));
    expect(lines[1]).toBe('Linen shirt,Navy,M,SF-1,10,4,6,6,Low stock');
    expect(text.endsWith('\r\n')).toBe(true);
  });
  it('quotes commas and quotes, and marks formula-like text', () => {
    const text = inventoryCsv([{ product_name: 'Shirt, "slim"', size: 'M', sku: '=SUM(A1)', on_hand: 0 }]);
    expect(text).toContain('"Shirt, ""slim"""');
    expect(text).toContain("'=SUM(A1)");
    expect(text).toContain(',Out of stock');
  });
  it('an empty list gives just the header', () => {
    expect(inventoryCsv([])).toBe(`${COLUMNS.join(',')}\r\n`);
    expect(inventoryCsv(null)).toBe(`${COLUMNS.join(',')}\r\n`);
  });
});

// END OF FILE
