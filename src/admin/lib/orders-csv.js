// @path: src/admin/lib/orders-csv.js
/**
 * orders-csv.js (PLAN_P8-D 003): the orders report as CSV text. Pure.
 * Safe cells: text starting with = + - @ tab or return gets a leading apostrophe so a spreadsheet cannot run it as a formula.
 * Money is paise (integer) turned into rupees with integer maths only.
 */
import { orderStatusLabel, paymentStatusLabel } from './order-model.js';

export const ORDER_CSV_COLUMNS = [
  'Order number', 'Placed (UTC)', 'Customer', 'Email', 'Items', 'Subtotal (INR)', 'Discount (INR)', 'Shipping (INR)',
  'COD charge (INR)', 'Total (INR)', 'Order status', 'Payment status', 'Payment method', 'Shipping method',
];

export function rupees(minor) {
  const n = Number(minor);
  if (!Number.isSafeInteger(n)) return '';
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

export function ordersCsv(rows) {
  const lines = [ORDER_CSV_COLUMNS.map(safeCell).join(',')];
  for (const r of rows || []) {
    lines.push(
      [
        r.order_number, r.placed_at, r.customer_name, r.contact_email, r.item_count,
        rupees(r.subtotal_minor), rupees(r.discount_total_minor), rupees(r.shipping_charge_minor),
        rupees(r.cod_charge_minor), rupees(r.total_minor),
        orderStatusLabel(r.order_status), paymentStatusLabel(r.payment_status), r.payment_method, r.shipping_method,
      ]
        .map(safeCell)
        .join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

// END OF FILE
