// @path: tests/unit/support-csv.test.js
import { describe, expect, it } from 'vitest';
import { SUPPORT_CSV_COLUMNS, indiaDate, safeCell, supportCsv } from '../../src/admin/lib/support-csv.js';

describe('support-csv', () => {
  it('guards formulas and quotes', () => {
    expect(safeCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(safeCell('a,b')).toBe('"a,b"');
    expect(safeCell('say "hi"')).toBe('"say ""hi"""');
    expect(safeCell(null)).toBe('');
  });
  it('shows India dates', () => {
    expect(indiaDate('2026-11-10T20:00:00Z')).toBe('2026-11-11');
    expect(indiaDate('bad')).toBe('');
  });
  it('writes a header and one line per request', () => {
    const csv = supportCsv([
      { ticket_number: 'TK-100001', created_at: '2026-11-11T05:00:00Z', name: '=Evil', email: 'a@b.c', category: 'order', subject: 'Where, is it?', status: 'open', priority: 'high', assignee_name: 'Ravi', order_number: 'SF-100031', last_message_at: '2026-11-11T06:00:00Z' },
    ]);
    const lines = csv.split('\r\n');
    expect(lines[0].split(',')).toHaveLength(SUPPORT_CSV_COLUMNS.length);
    expect(lines[1]).toContain("'=Evil");
    expect(lines[1]).toContain('"Where, is it?"');
    expect(lines[1]).toContain('Order inquiry');
    expect(lines[1]).toContain('High');
  });
  it('gives only the header for no rows', () => {
    expect(supportCsv([]).split('\r\n')).toHaveLength(2);
    expect(supportCsv(null).startsWith('Request')).toBe(true);
  });
});
// END OF FILE
