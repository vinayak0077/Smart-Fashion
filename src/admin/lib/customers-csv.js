// @path: src/admin/lib/customers-csv.js
// Turns customer list rows into safe CSV text (no network, no DOM).
// Row fields (ASSUMED, checked in Batch 2): name, email, phone, created_at,
// account_status, order_count, lifetime_value_minor, last_order_at.

import { accountStatusLabel } from './customer-model.js';

export const CUSTOMER_CSV_COLUMNS = Object.freeze([
  'Name',
  'Email',
  'Phone',
  'Registered (India date)',
  'Account status',
  'Orders',
  'Lifetime value (Rs)',
  'Last order (India date)',
]);

// Minor units (paise) to a plain rupee string with two decimals, e.g. 234800 -> "2348.00".
export function rupees(minor) {
  const n = Number(minor);
  if (!Number.isFinite(n)) return '';
  return (Math.round(n) / 100).toFixed(2);
}

// Customers type their own names, so a cell that starts with = + - @ tab or CR
// could run as a formula in a spreadsheet. A leading apostrophe stops that.
export function safeCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  if (/[",\r\n]/.test(text)) text = '"' + text.replace(/"/g, '""') + '"';
  return text;
}

// ISO timestamp -> YYYY-MM-DD in India time (UTC+5:30).
export function indiaDate(iso) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  return new Date(t + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function customersCsv(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const lines = [CUSTOMER_CSV_COLUMNS.map(safeCell).join(',')];
  for (const r of list) {
    lines.push(
      [
        r.name,
        r.email,
        r.phone,
        indiaDate(r.created_at),
        accountStatusLabel(r.account_status),
        Number.isFinite(Number(r.order_count)) ? Number(r.order_count) : 0,
        rupees(r.lifetime_value_minor || 0),
        indiaDate(r.last_order_at),
      ]
        .map(safeCell)
        .join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}
// END OF FILE
