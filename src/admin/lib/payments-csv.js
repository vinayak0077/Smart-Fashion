// @path: src/admin/lib/payments-csv.js
// CSV export of payments for finance. Pure: rows in, text out. No card data and no secrets are ever in a row.
// Text cells that start with = + - @ or a tab/return are prefixed with an apostrophe so a spreadsheet never runs them as a formula.
import { isCod, paymentStatusLabel, providerLabel } from './payment-model.js';

export const PAYMENT_CSV_COLUMNS = Object.freeze([
  'Order',
  'Payment reference',
  'Provider',
  'Amount (INR)',
  'Currency',
  'Status',
  'Refunded (INR)',
  'Created (India time)',
  'Paid or collected (India time)',
  'Failure or note',
]);

function rupees(minor) {
  const n = Number(minor);
  if (!Number.isFinite(n)) return '';
  return (n / 100).toFixed(2);
}

function indiaTime(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

/** One cell: safe against spreadsheet formulas, quoted when it holds a comma, quote or line break. */
export function csvCell(value) {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows from adminPaymentService.exportRows() -> CSV text (header line first, lines end with \r\n). */
export function paymentsCsv(rows = []) {
  const lines = [PAYMENT_CSV_COLUMNS.map(csvCell).join(',')];
  for (const r of Array.isArray(rows) ? rows : []) {
    const note = r.failure_reason || r.failure_code || r.staff_note || '';
    lines.push(
      [
        r.order_number || '',
        r.provider_payment_id || r.provider_order_id || (isCod(r) ? 'Cash on Delivery' : ''),
        providerLabel(r.provider),
        rupees(r.amount_minor),
        r.currency || 'INR',
        paymentStatusLabel(r.status),
        rupees(r.refunded_minor ?? 0),
        indiaTime(r.created_at),
        indiaTime(r.paid_at || r.captured_at || r.collected_at),
        note,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}
// END OF FILE
