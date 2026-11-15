// @path: src/admin/lib/report-model.js
// Pure helpers for the Analytics / Reports admin page: which reports exist, their plain-words definitions and rules, the table
// columns, grouping by day / week / month, number formatting and totals. No DOM, no network.
// Every number comes from real saved records read by the database (never made up here). Demo rows are left out unless chosen.
// Column names match the database function admin_report_get (migration 20261111001400); wording matched to it in Batch 2.
import { formatRupees } from './shipping-model.js';

export const REPORT_KEYS = Object.freeze([
  'revenue',
  'orders',
  'aov',
  'products',
  'categories',
  'low_stock',
  'acquisition',
  'returning',
  'coupons',
  'cancellations',
  'refunds',
  'payment_failures',
]);

export const REPORT_LABELS = Object.freeze({
  revenue: 'Revenue over time',
  orders: 'Orders over time',
  aov: 'Average order value',
  products: 'Best-selling products',
  categories: 'Best-performing categories',
  low_stock: 'Low-stock inventory',
  acquisition: 'Customer acquisition',
  returning: 'Returning customers',
  coupons: 'Coupon usage',
  cancellations: 'Cancellations and returns',
  refunds: 'Refund totals',
  payment_failures: 'Payment failures',
});

/** Which reports follow the chosen dates (the others show the situation right now). */
export const REPORTS_WITHOUT_DATES = Object.freeze(['low_stock']);

/**
 * Plain definitions printed above every report. "Counted orders" means an order that is not cancelled or expired and whose
 * payment is paid (online confirmed, or Cash on Delivery collected). Dates are India calendar days, both ends included.
 */
export const COUNTED_ORDERS_RULE =
  'Counted orders are orders that are not cancelled or expired and whose payment is paid (online confirmed, or Cash on Delivery collected). An order that was paid and later refunded still counts, and the refund is shown as Refunded. Unpaid and cancelled orders are left out.';

export const REPORT_DEFINITIONS = Object.freeze({
  revenue: `Revenue = the order totals of counted orders, grouped by the day the order was placed. It includes tax and delivery charges, so it is not profit. Refunded = refunds of counted orders that finished (were processed) in the same period. Net = revenue minus refunded. ${COUNTED_ORDERS_RULE}`,
  orders: 'Orders = all orders placed in the period, whatever their state, split by how the customer chose to pay (online or Cash on Delivery). Cancelled and unpaid orders are included here so you can see demand.',
  aov: `Average order value = revenue of counted orders divided by the number of counted orders, in rupees. ${COUNTED_ORDERS_RULE}`,
  products: `Best-selling products = units sold and revenue from the items of counted orders, highest revenue first (top 20). Revenue is the item price times quantity before order-level discounts. ${COUNTED_ORDERS_RULE}`,
  categories: `Best-performing categories = the same figures as best-selling products, added up per category of the product (top 20). A product that sits in more than one category is counted in each, so do not add the rows together. ${COUNTED_ORDERS_RULE}`,
  low_stock: 'Low-stock inventory = variants whose stock available to sell is at or below the low-stock level you set on the Inventory page. This is the situation right now, not a date range.',
  acquisition: 'Customer acquisition = customer accounts created in the period (staff accounts are left out).',
  returning: 'Returning customers = people who placed a counted order in the period and had placed at least one counted order before the period started. Percent = returning customers divided by all customers who ordered in the period. Guest orders are matched by email.',
  coupons: `Coupon usage = how many counted orders used each coupon code in the period and how much discount it gave. ${COUNTED_ORDERS_RULE}`,
  cancellations: 'Cancellations = orders cancelled in the period (by the day of cancellation). Returns = return requests created in the period.',
  refunds: 'Refund totals = refunds that finished (processed) in the period, by the day they were processed. Refunds still processing or failed are not counted.',
  payment_failures: 'Payment failures = online payments the provider reported as failed, by the day the payment was created, and their amount. Cash on Delivery that was not collected is not a provider failure and is not listed here.',
});

/** Column types: text | money (paise) | int | percent (0 to 100) | date. `sum` columns get a totals row. */
export const REPORT_COLUMNS = Object.freeze({
  revenue: [
    { key: 'period', label: 'Period', type: 'text' },
    { key: 'orders', label: 'Orders', type: 'int', sum: true },
    { key: 'revenue_minor', label: 'Revenue', type: 'money', sum: true },
    { key: 'refunded_minor', label: 'Refunded', type: 'money', sum: true },
    { key: 'net_minor', label: 'Net', type: 'money', sum: true },
  ],
  orders: [
    { key: 'period', label: 'Period', type: 'text' },
    { key: 'orders', label: 'All orders', type: 'int', sum: true },
    { key: 'online_orders', label: 'Chose online', type: 'int', sum: true },
    { key: 'cod_orders', label: 'Chose Cash on Delivery', type: 'int', sum: true },
  ],
  aov: [
    { key: 'period', label: 'Period', type: 'text' },
    { key: 'orders', label: 'Counted orders', type: 'int', sum: true },
    { key: 'revenue_minor', label: 'Revenue', type: 'money', sum: true },
    { key: 'aov_minor', label: 'Average order value', type: 'money' },
  ],
  products: [
    { key: 'product_name', label: 'Product', type: 'text' },
    { key: 'units', label: 'Units sold', type: 'int', sum: true },
    { key: 'revenue_minor', label: 'Revenue', type: 'money', sum: true },
  ],
  categories: [
    { key: 'category_name', label: 'Category', type: 'text' },
    { key: 'units', label: 'Units sold', type: 'int' },
    { key: 'revenue_minor', label: 'Revenue', type: 'money' },
  ],
  low_stock: [
    { key: 'product_name', label: 'Product', type: 'text' },
    { key: 'variant', label: 'Colour and size', type: 'text' },
    { key: 'sku', label: 'SKU', type: 'text' },
    { key: 'available', label: 'Available', type: 'int' },
    { key: 'low_stock_level', label: 'Low-stock level', type: 'int' },
  ],
  acquisition: [
    { key: 'period', label: 'Period', type: 'text' },
    { key: 'new_customers', label: 'New customers', type: 'int', sum: true },
  ],
  returning: [
    { key: 'period', label: 'Period', type: 'text' },
    { key: 'customers', label: 'Customers who ordered', type: 'int' },
    { key: 'returning_customers', label: 'Returning customers', type: 'int' },
    { key: 'returning_percent', label: 'Returning share', type: 'percent' },
  ],
  coupons: [
    { key: 'code', label: 'Coupon', type: 'text' },
    { key: 'uses', label: 'Orders', type: 'int', sum: true },
    { key: 'discount_minor', label: 'Discount given', type: 'money', sum: true },
  ],
  cancellations: [
    { key: 'period', label: 'Period', type: 'text' },
    { key: 'cancelled_orders', label: 'Cancelled orders', type: 'int', sum: true },
    { key: 'return_requests', label: 'Return requests', type: 'int', sum: true },
  ],
  refunds: [
    { key: 'period', label: 'Period', type: 'text' },
    { key: 'refund_count', label: 'Refunds', type: 'int', sum: true },
    { key: 'refunded_minor', label: 'Refunded', type: 'money', sum: true },
  ],
  payment_failures: [
    { key: 'period', label: 'Period', type: 'text' },
    { key: 'failed_count', label: 'Failed payments', type: 'int', sum: true },
    { key: 'failed_minor', label: 'Amount', type: 'money', sum: true },
  ],
});

export const GROUPINGS = Object.freeze(['day', 'week', 'month']);
export const GROUPING_LABELS = Object.freeze({ day: 'By day', week: 'By week', month: 'By month' });
/** Reports whose rows are periods (and so can be grouped). */
export const GROUPED_REPORTS = Object.freeze(['revenue', 'orders', 'aov', 'acquisition', 'returning', 'cancellations', 'refunds', 'payment_failures']);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isReport(key) {
  return REPORT_KEYS.includes(key);
}

export function reportLabel(key) {
  return REPORT_LABELS[key] || '';
}

export function reportDefinition(key) {
  return REPORT_DEFINITIONS[key] || '';
}

export function reportColumns(key) {
  return REPORT_COLUMNS[key] ? REPORT_COLUMNS[key].map((c) => ({ ...c })) : [];
}

export function usesDates(key) {
  return isReport(key) && !REPORTS_WITHOUT_DATES.includes(key);
}

export function isGrouped(key) {
  return GROUPED_REPORTS.includes(key);
}

function dayNumber(day) {
  if (!DAY.test(day || '')) return null;
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(t) ? null : Math.round(t / 86400000);
}

/** Number of calendar days in a range, both ends included. 0 when the range is not valid. */
export function rangeDays(from, to) {
  const a = dayNumber(from);
  const b = dayNumber(to);
  if (a === null || b === null || b < a) return 0;
  return b - a + 1;
}

/** A sensible grouping for the range: up to 31 days by day, up to 180 days by week, longer by month. */
export function defaultGrouping(from, to) {
  const days = rangeDays(from, to);
  if (days <= 31) return 'day';
  if (days <= 180) return 'week';
  return 'month';
}

/** A valid grouping: the chosen one if known, else the default for the range. */
export function normalizeGrouping(value, from, to) {
  return GROUPINGS.includes(value) ? value : defaultGrouping(from, to);
}

/** Period text for a period start date: "2026-11-03", "Week of 2026-11-02" or "Nov 2026". Unknown values come back unchanged. */
export function periodLabel(start, grouping) {
  const s = String(start ?? '').slice(0, 10);
  if (!DAY.test(s)) return String(start ?? '');
  if (grouping === 'month') return `${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
  if (grouping === 'week') return `Week of ${s}`;
  return s;
}

/** Whole rupees-and-paise average, rounded to the nearest paisa. 0 when there are no orders. */
export function averageOrderValue(revenueMinor, orders) {
  const r = Number(revenueMinor);
  const n = Number(orders);
  if (!Number.isFinite(r) || !Number.isFinite(n) || n <= 0) return 0;
  return Math.round(r / n);
}

/** part / whole as a percentage with one decimal, as a number (12.5). 0 when whole is 0. */
export function percentOf(part, whole) {
  const p = Number(part);
  const w = Number(whole);
  if (!Number.isFinite(p) || !Number.isFinite(w) || w <= 0) return 0;
  return Math.round((p / w) * 1000) / 10;
}

/** One cell for the screen. Unknown or missing numbers show as a dash, never as 0 that looks real. */
export function formatCell(value, type) {
  if (type === 'text' || type === 'date') return value === null || value === undefined ? '' : String(value);
  const n = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(n)) return '-';
  if (type === 'money') return n < 0 ? `-${formatRupees(-n)}` : formatRupees(n);
  if (type === 'percent') return `${n.toFixed(1)}%`;
  return String(Math.round(n));
}

/** Rows from the database -> rows of display text for a report. Period columns are turned into period labels. */
export function displayRows(report, rows, grouping = 'day') {
  const columns = reportColumns(report);
  return (Array.isArray(rows) ? rows : []).map((row) =>
    columns.map((c) => (c.key === 'period' ? periodLabel(row.period, grouping) : formatCell(row[c.key], c.type))),
  );
}

/** Sums the `sum` columns. Returns null when the report has none or there are no rows. Other columns are left empty. */
export function totalsRow(report, rows) {
  const columns = reportColumns(report);
  if (!columns.some((c) => c.sum) || !Array.isArray(rows) || rows.length === 0) return null;
  const out = {};
  for (const c of columns) {
    if (c.sum) out[c.key] = rows.reduce((acc, r) => acc + (Number(r[c.key]) || 0), 0);
  }
  return out;
}

/** The total row as display text, same column order. The first column says "Total". */
export function displayTotals(report, rows) {
  const totals = totalsRow(report, rows);
  if (!totals) return null;
  return reportColumns(report).map((c, i) => (i === 0 ? 'Total' : c.key in totals ? formatCell(totals[c.key], c.type) : ''));
}

/** Words for an empty report. */
export function emptyReportMessage(report) {
  if (report === 'low_stock') return 'No variants are at or below the low-stock level right now.';
  return 'No records in these dates. Try a longer date range.';
}

/** The dates of a request as a plain sentence for the page and the CSV file. */
export function rangeWords(from, to) {
  const days = rangeDays(from, to);
  if (!days) return 'Choose a valid date range.';
  return `${from} to ${to} (India time, ${days} ${days === 1 ? 'day' : 'days'})`;
}
// END OF FILE
