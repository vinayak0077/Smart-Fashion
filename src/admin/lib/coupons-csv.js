// @path: src/admin/lib/coupons-csv.js
// Coupons as safe CSV text. Pure code. Text that starts with = + - @ is defused
// so a spreadsheet cannot run it as a formula.

import { couponState, couponStateLabel } from './coupon-model.js';

export const COUPON_CSV_COLUMNS = Object.freeze([
  'Code',
  'Description',
  'Type',
  'Discount',
  'Minimum order (Rs)',
  'Maximum discount (Rs)',
  'Starts (India time)',
  'Ends (India time)',
  'Total limit',
  'Per-customer limit',
  'Times used',
  'First order only',
  'Excludes sale items',
  'State',
]);

export function rupees(minor) {
  if (minor === null || minor === undefined || minor === '') return '';
  const n = Number(minor);
  if (!Number.isFinite(n)) return '';
  return (n / 100).toFixed(2);
}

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

export function couponsCsv(rows, now = new Date()) {
  const lines = [COUPON_CSV_COLUMNS.map(safeCell).join(',')];
  for (const r of rows || []) {
    const discount = r.type === 'percent' ? `${r.percent ?? ''}%` : rupees(r.amount_minor);
    const cells = [
      r.code,
      r.description,
      r.type === 'percent' ? 'Percentage' : r.type === 'fixed' ? 'Fixed' : '',
      discount,
      rupees(r.min_order_minor),
      rupees(r.max_discount_minor),
      indiaDate(r.starts_at),
      indiaDate(r.ends_at),
      r.usage_limit ?? '',
      r.per_user_limit ?? '',
      r.used_count ?? 0,
      r.first_order_only ? 'Yes' : 'No',
      r.excludes_discounted_items ? 'Yes' : 'No',
      couponStateLabel(couponState(r, now)),
    ];
    lines.push(cells.map(safeCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
// END OF FILE
