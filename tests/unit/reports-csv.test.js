// @path: tests/unit/reports-csv.test.js
import { describe, expect, it } from 'vitest';
import { reportCsv } from '../../src/admin/lib/reports-csv.js';

const rows = [
  { period: '2026-11-01', orders: 2, revenue_minor: 10050, refunded_minor: 0, net_minor: 10050 },
  { period: '2026-11-02', orders: 1, revenue_minor: 5000, refunded_minor: 7000, net_minor: -2000 },
];

describe('reportCsv', () => {
  it('writes the report name, dates, demo choice and definition before the table', () => {
    const csv = reportCsv('revenue', rows, { from: '2026-11-01', to: '2026-11-02' });
    expect(csv.startsWith('Report,Revenue over time\r\n')).toBe(true);
    expect(csv.includes('From,2026-11-01')).toBe(true);
    expect(csv.includes('To,2026-11-02')).toBe(true);
    expect(csv.includes('Demo data,left out')).toBe(true);
    expect(csv.includes('Definition,')).toBe(true);
  });
  it('writes money in rupees with two decimals and keeps the minus sign', () => {
    const csv = reportCsv('revenue', rows, { from: '2026-11-01', to: '2026-11-02' });
    expect(csv.includes('2026-11-01,2,100.50,0.00,100.50')).toBe(true);
    expect(csv.includes('2026-11-02,1,50.00,70.00,-20.00')).toBe(true);
  });
  it('adds a Total line', () => {
    const csv = reportCsv('revenue', rows, { from: '2026-11-01', to: '2026-11-02' });
    expect(csv.includes('Total,3,150.50,70.00,80.50')).toBe(true);
  });
  it('labels money columns with INR', () => {
    expect(reportCsv('revenue', rows, { from: 'a', to: 'b' }).includes('Revenue (INR)')).toBe(true);
  });
  it('uses period labels for the chosen grouping', () => {
    const csv = reportCsv('revenue', [{ period: '2026-11-01', orders: 1, revenue_minor: 1, refunded_minor: 0, net_minor: 1 }], { grouping: 'month' });
    expect(csv.includes('Nov 2026,')).toBe(true);
  });
  it('leaves the date lines out of a report that has no dates', () => {
    const csv = reportCsv('low_stock', [{ product_name: 'Shirt', variant: 'Blue / M', sku: 'SH-1', available: 2, low_stock_level: 5 }]);
    expect(csv.includes('From,')).toBe(false);
    expect(csv.includes('Shirt,Blue / M,SH-1,2,5')).toBe(true);
  });
  it('makes text cells safe against spreadsheet formulas', () => {
    const csv = reportCsv('products', [{ product_name: '=HYPERLINK("x")', units: 1, revenue_minor: 100 }]);
    expect(csv.includes("\"'=HYPERLINK(\"\"x\"\")\"")).toBe(true);
  });
  it('writes only the header when there are no rows', () => {
    const csv = reportCsv('coupons', []);
    expect(csv.includes('Coupon,Orders,Discount given (INR)')).toBe(true);
    expect(csv.includes('Total,')).toBe(false);
  });
});
// END OF FILE
