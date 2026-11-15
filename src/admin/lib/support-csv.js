// @path: src/admin/lib/support-csv.js
// Support requests as CSV text (no network, no DOM). The page downloads the text as a file.
// Cells that start with = + - @ (or a tab or carriage return) get a leading apostrophe so a spreadsheet never runs them as a formula.
// Dates are shown as India dates (Asia/Kolkata).
import { categoryLabel, priorityLabel, supportStatusLabel } from './support-model.js';

export const SUPPORT_CSV_COLUMNS = Object.freeze([
  'Request',
  'Created',
  'Name',
  'Email',
  'Category',
  'Subject',
  'Status',
  'Priority',
  'Assigned to',
  'Order',
  'Last message',
]);

export function safeCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function indiaDate(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Kolkata' }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function supportCsv(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const lines = [SUPPORT_CSV_COLUMNS.map(safeCell).join(',')];
  for (const r of list) {
    lines.push(
      [
        r.ticket_number,
        indiaDate(r.created_at),
        r.name,
        r.email,
        categoryLabel(r.category),
        r.subject,
        supportStatusLabel(r.status),
        priorityLabel(r.priority),
        r.assignee_name || '',
        r.order_number || '',
        indiaDate(r.last_message_at),
      ]
        .map(safeCell)
        .join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}
// END OF FILE
