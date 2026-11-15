// @path: tests/unit/product-csv.test.js
import { describe, expect, it } from 'vitest';
import { checkCsvFile, COLUMNS, exportCsv, groupByProduct, issueText, parseCsv, rowsFromCsv, summaryText, templateCsv } from '../../src/admin/lib/product-csv.js';

describe('parseCsv', () => {
  it('reads quotes, commas, line breaks and a BOM', () => {
    const rows = parseCsv('\uFEFFa,"b,c","say ""hi"""\r\nx,"two\nlines",z\n');
    expect(rows).toEqual([['a', 'b,c', 'say "hi"'], ['x', 'two\nlines', 'z']]);
  });
  it('refuses an unclosed quote', () => {
    let failed = false;
    try {
      parseCsv('a,"b');
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
  });
});

describe('template and export', () => {
  it('has the header and two sample rows that read back', () => {
    const rows = rowsFromCsv(templateCsv());
    expect(parseCsv(templateCsv())[0]).toEqual(COLUMNS);
    expect(rows).toHaveLength(2);
    expect(rows[0].base_price_minor).toBe(129900);
    expect(rows[0].sale_price_minor).toBe(99900);
    expect(rows[1].on_hand).toBe(5);
    expect(rows[0].status).toBe('draft');
  });
  it('exports one row per variant in rupees and quotes text', () => {
    const text = exportCsv([{ slug: 'p', name: 'Shirt, long', category_slug: 'shirts', base_price_minor: 129950, sale_price_minor: null, status: 'published', variants: [{ color: 'Red', size: 'M', sku: 'P-R-M', on_hand: 3 }, { color: 'Red', size: 'L', sku: 'P-R-L' }] }]);
    const table = parseCsv(text);
    expect(table).toHaveLength(3);
    expect(table[1][1]).toBe('Shirt, long');
    expect(table[1][3]).toBe('1299.50');
    expect(table[2][7]).toBe('0');
  });
  it('marks formula-like text so a spreadsheet does not run it', () => {
    const table = parseCsv(exportCsv([{ slug: 'p', name: '=SUM(A1)', base_price_minor: 100, variants: [{ color: 'r', size: 'm', sku: 'AB' }] }]));
    expect(table[1][1]).toBe("'=SUM(A1)");
  });
  it('writes sale dates as India-time dates', () => {
    const table = parseCsv(exportCsv([{ slug: 'p', name: 'n', base_price_minor: 100, sale_price_minor: 50, sale_start: '2026-12-01T20:00:00Z', sale_end: '2026-12-10T00:00:00Z', variants: [{ color: 'r', size: 'm', sku: 'AB' }] }]));
    expect(table[1][10]).toBe('2026-12-02');
    expect(table[1][11]).toBe('2026-12-10');
  });
});

describe('rowsFromCsv', () => {
  it('reads every row, skips blank lines and ignores extra columns', () => {
    const csv = 'product_slug,product_name,category_slug,base_price,color,size,sku,on_hand,extra\np,N,c,10,r,m,AB,1,x\n\np,N,c,10,r,l,AC,2,y\n';
    const rows = rowsFromCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[1].row).toBe(4);
    expect(rows[1].sku).toBe('AC');
  });
  it('gives null for values it cannot read, and nothing for a header-only file', () => {
    const rows = rowsFromCsv('product_slug,product_name,category_slug,base_price,color,size,sku,on_hand\np,N,c,abc,r,m,AB,-1\n');
    expect(rows[0].base_price_minor).toBeNull();
    expect(rows[0].on_hand).toBeNull();
    expect(rowsFromCsv('product_slug\n')).toHaveLength(0);
  });
});

describe('file check and report text', () => {
  it('checks the file', () => {
    expect(checkCsvFile({ name: 'a.csv', size: 100 })).toBe('');
    expect(checkCsvFile({ name: 'a.xlsx', size: 100 })).toBeTruthy();
    expect(checkCsvFile({ name: 'a.csv', size: 0 })).toBeTruthy();
    expect(checkCsvFile({ name: 'a.csv', size: 2000000 })).toBeTruthy();
    expect(checkCsvFile(null)).toBeTruthy();
  });
  it('groups variants under their product', () => {
    const groups = groupByProduct(rowsFromCsv(templateCsv()));
    expect(groups).toHaveLength(1);
    expect(groups[0].variants).toHaveLength(2);
    expect(groups[0].name).toBe('Sample linen shirt');
  });
  it('writes problems and the summary as sentences', () => {
    expect(issueText({ row: 5, field: 'sku', message: 'bad' })).toBe('Row 5 (sku): bad');
    expect(issueText({ row: null, field: 'color', message: 'missing' })).toBe('Column color: missing');
    expect(issueText({ row: null, field: null, message: 'empty' })).toBe('File: empty');
    expect(summaryText({ ok: true, products: 1, variants: 2, errors: [] })).toBeTruthy();
    expect(summaryText({ ok: false, products: 0, variants: 0, errors: [{}], truncated: true })).toBeTruthy();
  });
});

// END OF FILE
