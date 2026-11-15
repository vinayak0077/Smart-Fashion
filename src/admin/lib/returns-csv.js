// @path: src/admin/lib/returns-csv.js
/**
 * returns-csv.js (PLAN_P8-E 003): the returns report as CSV text. Pure.
 * Safe cells: text starting with = + - @ tab or return gets a leading apostrophe so a spreadsheet cannot run it as a formula.
 * Money is paise (integer) turned into rupees with integer maths only.
 */
import { requestTypeLabel, returnStatusLabel } from './return-model.js';

export const RETURN_CSV_COLUMNS = [
  'Order number', 'Requested (UTC)', 'Customer', 'Email', 'Type', 'Status', 'Reason', 'Items', 'Requested refund (INR)', 'Approved refund (INR)',
];

export function rupees(minor) {
  const n = Number(minor);
  if (minor === null || minor === undefined || minor === '' || !Number.isSafeInteger(n)) return '';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function safeCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function returnsCsv(rows) {
  const lines = [RETURN_CSV_COLUMNS.map(safeCell).join(',')];
  for (const r of rows || []) {
    lines.push(
      [
        r.order_number, r.created_at, r.customer_name, r.contact_email,
        requestTypeLabel(r.request_type), returnStatusLabel(r.status), r.reason_code, r.item_count,
        rupees(r.requested_amount_minor), rupees(r.approved_amount_minor),
      ]
        .map(safeCell)
        .join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

// END OF FILE
