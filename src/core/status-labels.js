/**
 * Customer-facing status labels: the ONE mapping table (PART 3.3).
 * Three separate machines (order, payment, return) have three separate maps. Never mix them.
 * Pure functions, no imports, safe to use anywhere (including tests).
 *
 * `tone` is a hint for badge colour: 'neutral' | 'info' | 'success' | 'warning' | 'danger'.
 */

const ORDER = Object.freeze({
  pending_payment: { label: 'Awaiting payment', tone: 'warning' },
  awaiting_confirmation: { label: 'Order placed', tone: 'info' },
  confirmed: { label: 'Order placed', tone: 'info' },
  processing: { label: 'Processing', tone: 'info' },
  packed: { label: 'Processing', tone: 'info' },
  shipped: { label: 'Shipped', tone: 'info' },
  delivered: { label: 'Delivered', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  expired: { label: 'Payment not completed', tone: 'danger' },
});

// Not in the brief's list: payment labels, written so customers see plain words (DECISIONS_LOG P2-16).
const PAYMENT = Object.freeze({
  unpaid: { label: 'Unpaid', tone: 'neutral' },
  pending: { label: 'Payment pending', tone: 'warning' },
  paid: { label: 'Paid', tone: 'success' },
  failed: { label: 'Payment failed', tone: 'danger' },
  partially_refunded: { label: 'Partly refunded', tone: 'info' },
  refunded: { label: 'Refunded', tone: 'info' },
});

const RETURN = Object.freeze({
  submitted: { label: 'Return requested', tone: 'info' },
  under_review: { label: 'Return requested', tone: 'info' },
  approved: { label: 'Return approved', tone: 'success' },
  rejected: { label: 'Return declined', tone: 'danger' },
  item_received: { label: 'Return received', tone: 'info' },
  refund_processing: { label: 'Refund processing', tone: 'info' },
  refunded: { label: 'Refunded', tone: 'success' },
  closed: { label: 'Closed', tone: 'neutral' },
});

const UNKNOWN = Object.freeze({ label: 'Status unavailable', tone: 'neutral' });

function pick(table, status) {
  return typeof status === 'string' && Object.prototype.hasOwnProperty.call(table, status) ? table[status] : UNKNOWN;
}

/** @param {string} status an order_status value @returns {string} */
export function orderStatusLabel(status) {
  return pick(ORDER, status).label;
}
export function orderStatusTone(status) {
  return pick(ORDER, status).tone;
}

/** @param {string} status a payment_status value @returns {string} */
export function paymentStatusLabel(status) {
  return pick(PAYMENT, status).label;
}
export function paymentStatusTone(status) {
  return pick(PAYMENT, status).tone;
}

/** @param {string} status a return_requests.status value @returns {string} */
export function returnStatusLabel(status) {
  return pick(RETURN, status).label;
}
export function returnStatusTone(status) {
  return pick(RETURN, status).tone;
}

/** The status values each map knows (used by tests). */
export const KNOWN_STATUSES = Object.freeze({
  order: Object.freeze(Object.keys(ORDER)),
  payment: Object.freeze(Object.keys(PAYMENT)),
  return: Object.freeze(Object.keys(RETURN)),
});

// END OF FILE
