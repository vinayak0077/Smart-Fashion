// @path: tests/unit/reviews-csv.test.js
import { describe, expect, it } from 'vitest';
import { indiaDate, REVIEW_CSV_COLUMNS, reviewsCsv, safeCell } from '../../src/admin/lib/reviews-csv.js';

describe('reviews-csv', () => {
  it('defuses spreadsheet formulas and quotes commas', () => {
    expect(safeCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(safeCell('@x')).toBe("'@x");
    expect(safeCell('a, b')).toBe('"a, b"');
    expect(safeCell('say "hi"')).toBe('"say ""hi"""');
    expect(safeCell('line1\nline2')).toBe('line1 line2');
    expect(safeCell(null)).toBe('');
  });
  it('writes India time', () => {
    expect(indiaDate('2026-11-11T20:00:00Z')).toBe('2026-11-12 01:30');
    expect(indiaDate('')).toBe('');
    expect(indiaDate('bad')).toBe('');
  });
  it('writes a header and one line per review without the email', () => {
    const csv = reviewsCsv([
      {
        product_name: 'Linen shirt',
        rating: 4,
        title: 'Nice',
        body: 'Fits well, soft cloth',
        customer_name: 'Asha',
        order_number: 'SF-100031',
        email: 'asha@example.com',
        status: 'approved',
        created_at: '2026-11-11T20:00:00Z',
        updated_at: '2026-11-11T20:00:00Z',
        staff_note: '=cmd',
      },
    ]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(REVIEW_CSV_COLUMNS.join(','));
    expect(lines[1]).toBe('Linen shirt,4,Nice,"Fits well, soft cloth",Asha (order SF-100031),Approved (public),2026-11-12 01:30,2026-11-12 01:30,\'=cmd');
    expect(csv).not.toContain('asha@example.com');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
  it('writes only the header for no rows', () => {
    expect(reviewsCsv([])).toBe(REVIEW_CSV_COLUMNS.join(',') + '\r\n');
    expect(reviewsCsv(null)).toBe(REVIEW_CSV_COLUMNS.join(',') + '\r\n');
  });
});
// END OF FILE
