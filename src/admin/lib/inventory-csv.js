// @path: src/admin/lib/inventory-csv.js
/**
 * inventory-csv.js (PLAN_P8-C 003): the inventory report as CSV text (PART 7 section 3 "Export inventory reports").
 * Pure. One row per size. Text that starts like a spreadsheet formula (= + - @) is marked as plain text so the file cannot run
 * anything when opened (same rule as product-csv.js).
 */
import { STATUS_LABELS, availableOf, stockStatus } from './inventory-model.js';

export const COLUMNS = ['product', 'color', 'size', 'sku', 'on_hand', 'reserved', 'available', 'low_stock_threshold', 'status'];

function cell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * @param {Array<{ product_name: string, color?: string, size: string, sku: string, on_hand: number, reserved?: number, low_stock_threshold?: number }>} rows
 * @returns {string} CSV text with a header line
 */
export function inventoryCsv(rows) {
  const lines = [COLUMNS.join(',')];
  for (const r of rows || []) {
    lines.push([
      r.product_name, r.color || '', r.size, r.sku, r.on_hand ?? 0, r.reserved ?? 0, availableOf(r), r.low_stock_threshold ?? 0, STATUS_LABELS[stockStatus(r)],
    ].map(cell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

// END OF FILE
