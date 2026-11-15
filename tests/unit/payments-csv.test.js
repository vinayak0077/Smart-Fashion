// @path: tests/unit/payments-csv.test.js
import { describe, expect, it } from 'vitest';
import { csvCell, PAYMENT_CSV_COLUMNS, paymentsCsv } from '../../src/admin/lib/payments-csv.js';

describe('payments-csv: cells', () => {
  it('leaves plain text alone and quotes commas, quotes and line breaks', () => {
    expect(csvCell('hello')).toBe('hello');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('blocks spreadsheet formulas', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+91 98')).toBe("'+91 98");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@cmd')).toBe("'@cmd");
  });
});

describe('payments-csv: rows', () => {
  it('writes the header first and one line per payment', () => {
    const text = paymentsCsv([
      {
        order_number: 'SF-100031',
        provider: 'razorpay',
        provider_payment_id: 'pay_ABC123',
        amount_minor: 234800,
        currency: 'INR',
        status: 'captured',
        refunded_minor: 50000,
        created_at: '2026-11-10T08:30:00Z',
        paid_at: '2026-11-10T08:31:00Z',
      },
    ]);
    const lines = text.trimEnd().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(PAYMENT_CSV_COLUMNS.join(','));
    expect(lines[1]).toBe('SF-100031,pay_ABC123,Razorpay,2348.00,INR,Paid,500.00,2026-11-10 14:00,2026-11-10 14:01,');
  });

  it('handles Cash on Delivery, failures and missing fields without throwing', () => {
    const text = paymentsCsv([
      { order_number: 'SF-1', provider: 'cod', amount_minor: 100000, status: 'awaiting_confirmation' },
      { order_number: 'SF-2', provider: 'razorpay', amount_minor: 5000, status: 'failed', failure_reason: 'Bank said no, sorry' },
      {},
    ]);
    const lines = text.trimEnd().split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toBe('SF-1,Cash on Delivery,Cash on Delivery,1000.00,INR,Cash on Delivery: waiting for staff,0.00,,,');
    expect(lines[2]).toContain('"Bank said no, sorry"');
    expect(lines[2]).toContain(',Failed,');
  });

  it('gives only the header for no rows or bad input', () => {
    expect(paymentsCsv([]).trimEnd().split('\r\n')).toHaveLength(1);
    expect(paymentsCsv(null).trimEnd().split('\r\n')).toHaveLength(1);
  });
});
// END OF FILE
