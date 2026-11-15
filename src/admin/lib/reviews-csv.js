// @path: src/admin/lib/reviews-csv.js
// Reviews as safe CSV text. Pure code. Text that starts with = + - @ is defused
// so a spreadsheet cannot run it as a formula. Customers are shown by name and order number, never by email.

import { customerReference, reviewStateLabel } from './review-model.js';

export const REVIEW_CSV_COLUMNS = Object.freeze([
  'Product',
  'Rating',
  'Title',
  'Review',
  'Customer',
  'State',
  'Submitted (India time)',
  'Last changed (India time)',
  'Staff note',
]);

export function safeCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v).replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t]/.test(s)) s = "'" + s;
  if (/[",]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

const FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function indiaDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = Object.fromEntries(FMT.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export function reviewsCsv(rows) {
  const lines = [REVIEW_CSV_COLUMNS.map(safeCell).join(',')];
  for (const r of rows || []) {
    const cells = [
      r.product_name,
      r.rating ?? '',
      r.title,
      r.body,
      customerReference(r),
      reviewStateLabel(r.status),
      indiaDate(r.created_at),
      indiaDate(r.updated_at),
      r.staff_note,
    ];
    lines.push(cells.map(safeCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
// END OF FILE
