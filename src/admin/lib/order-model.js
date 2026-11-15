// @path: src/admin/lib/order-model.js
/**
 * order-model.js (PLAN_P8-D 001): pure rules for the admin Orders module. No network, no page code.
 * DISPLAY AND PRE-CHECK ONLY: the database (transition_order and the admin order functions) repeats every rule.
 * Staff moves follow PART 3.3. A staff member can never mark an order paid, and cannot confirm or expire an
 * unpaid online order (the verified payment or the expiry job does that).
 */

export const ORDER_STATUS_LABELS = {
  pending_payment: 'Awaiting payment',
  awaiting_confirmation: 'Awaiting confirmation',
  confirmed: 'Confirmed',
  processing: 'Processing',
  packed: 'Packed',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  expired: 'Payment not completed',
};

export const PAYMENT_STATUS_LABELS = {
  unpaid: 'Unpaid',
  pending: 'Payment pending',
  paid: 'Paid',
  failed: 'Payment failed',
  partially_refunded: 'Partly refunded',
  refunded: 'Refunded',
};

/** Moves a staff member may ask for, from PART 3.3. */
export const STAFF_MOVES = {
  pending_payment: ['cancelled'],
  awaiting_confirmation: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['packed', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
  expired: [],
};

/** The 13 list filters of PART 3.3 "Admin filter mapping". */
export const ORDER_FILTERS = [
  { value: 'new', label: 'New orders' },
  { value: 'awaiting_confirmation', label: 'Awaiting confirmation' },
  { value: 'processing', label: 'Processing' },
  { value: 'packed', label: 'Packed' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'payment_pending', label: 'Payment pending' },
  { value: 'payment_failed', label: 'Payment failed' },
  { value: 'return_requested', label: 'Return requested' },
  { value: 'refund_pending', label: 'Refund pending' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'needs_attention', label: 'Needs attention' },
];

export const ORDER_SORT_FIELDS = ['placed_at', 'order_number', 'customer', 'total', 'order_status', 'payment_status'];

export const REASON_MIN = 5;
export const REASON_MAX = 500;
export const NOTE_MAX = 1000;

export function orderStatusLabel(status) {
  return ORDER_STATUS_LABELS[status] || String(status ?? '');
}

export function paymentStatusLabel(status) {
  return PAYMENT_STATUS_LABELS[status] || String(status ?? '');
}

/** Returns a known filter value or 'all'. */
export function cleanFilter(value) {
  return ORDER_FILTERS.some((f) => f.value === value) ? value : 'all';
}

/** Returns a known sort field, else 'placed_at'. */
export function cleanSortField(value) {
  return ORDER_SORT_FIELDS.includes(value) ? value : 'placed_at';
}

/**
 * Statuses a staff member may move this order to. [] when nothing is possible.
 * An unpaid online order may only be cancelled; confirmation happens when the payment is verified.
 */
export function allowedNextStatuses(order) {
  const from = order?.order_status;
  const moves = STAFF_MOVES[from] || [];
  if (from === 'pending_payment' && order?.payment_method === 'online') return moves.filter((s) => s === 'cancelled');
  return [...moves];
}

export function needsReason(toStatus) {
  return toStatus === 'cancelled';
}

/** @returns {{ valid: boolean, errors: Record<string,string> }} */
export function validateStatusChange(order, toStatus, reason) {
  const errors = {};
  const allowed = allowedNextStatuses(order);
  if (!allowed.includes(toStatus)) {
    errors.status = `This order cannot move from ${orderStatusLabel(order?.order_status)} to ${orderStatusLabel(toStatus)}.`;
  }
  const text = String(reason ?? '').trim();
  if (needsReason(toStatus)) {
    if (text.length < REASON_MIN) errors.reason = `Write a reason of at least ${REASON_MIN} characters.`;
  }
  if (text.length > REASON_MAX) errors.reason = `Keep the reason under ${REASON_MAX + 1} characters.`;
  return { valid: Object.keys(errors).length === 0, errors };
}

/** Tracking is typed by hand (D21). The link is optional and must be https. */
export function validateTracking(input) {
  const errors = {};
  const carrier = String(input?.carrier ?? '').trim();
  const number = String(input?.number ?? '').trim();
  const url = String(input?.url ?? '').trim();
  if (carrier.length < 2 || carrier.length > 60) errors.carrier = 'Enter the courier name (2 to 60 characters).';
  if (number.length < 3 || number.length > 60 || !/^[A-Za-z0-9][A-Za-z0-9 \-/]*$/.test(number)) {
    errors.number = 'Enter the tracking number (3 to 60 letters, numbers, spaces or dashes).';
  }
  if (url) {
    let ok;
    try {
      ok = new URL(url).protocol === 'https:' && url.length <= 500;
    } catch {
      ok = false;
    }
    if (!ok) errors.url = 'The tracking link must start with https://';
  }
  return { valid: Object.keys(errors).length === 0, errors, value: { carrier, number, url: url || null } };
}

export function validateNote(text) {
  const note = String(text ?? '').trim();
  const errors = {};
  if (!note) errors.note = 'Write a note first.';
  else if (note.length > NOTE_MAX) errors.note = `Keep the note under ${NOTE_MAX + 1} characters.`;
  return { valid: Object.keys(errors).length === 0, errors, value: note };
}

/** Tracking can be added once an order is packed, shipped or delivered. */
export function canEditTracking(order) {
  return ['packed', 'shipped', 'delivered'].includes(order?.order_status);
}

/** Page rule: who sees buttons. The database checks again. */
export function canManageOrders(permissions) {
  return Array.isArray(permissions) && permissions.includes('orders.manage');
}

/** Row alert words for the list (not colour only). */
export function orderAlerts(order) {
  const alerts = [];
  if (order?.requires_attention) alerts.push('Needs attention');
  if (order?.payment_status === 'failed') alerts.push('Payment failed');
  if (order?.has_open_return) alerts.push('Return open');
  if (order?.has_pending_refund) alerts.push('Refund pending');
  return alerts;
}

// END OF FILE
