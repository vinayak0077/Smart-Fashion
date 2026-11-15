// @path: src/admin/lib/return-model.js
/**
 * return-model.js (PLAN_P8-E 001): pure rules for the admin Returns and Refunds module. No network, no page code.
 * DISPLAY AND PRE-CHECK ONLY: the database functions and the create-refund Edge Function repeat every rule.
 * Staff can move a request along the review steps. They can NEVER set "refund_processing" or "refunded" by hand:
 * those come only from the refund function after the payment provider answered. Exchanges are deferred (D17).
 */

export const RETURN_STATUS_LABELS = {
  submitted: 'Submitted',
  under_review: 'Under review',
  approved: 'Approved',
  rejected: 'Rejected',
  item_received: 'Item received',
  refund_processing: 'Refund processing',
  refunded: 'Refunded',
  closed: 'Closed',
};

export const REQUEST_TYPE_LABELS = {
  cancellation: 'Cancellation',
  return: 'Return',
  refund: 'Refund',
};

/** Moves a staff member may ask for by button. */
export const STAFF_MOVES = {
  submitted: ['under_review', 'rejected'],
  under_review: ['approved', 'rejected'],
  approved: ['item_received', 'closed'],
  rejected: ['closed'],
  item_received: ['closed'],
  refund_processing: [],
  refunded: ['closed'],
  closed: [],
};

/** Statuses where staff still has work to do. */
export const OPEN_STATUSES = ['submitted', 'under_review', 'approved', 'item_received', 'refund_processing'];

export const RETURN_STATUS_FILTERS = [
  { value: 'open', label: 'Open requests' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'under_review', label: 'Under review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'item_received', label: 'Item received' },
  { value: 'refund_processing', label: 'Refund processing' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'closed', label: 'Closed' },
];

export const REQUEST_TYPE_FILTERS = [
  { value: 'cancellation', label: 'Cancellation' },
  { value: 'return', label: 'Return' },
  { value: 'refund', label: 'Refund' },
];

export const RETURN_SORT_FIELDS = ['created_at', 'order_number', 'customer', 'status', 'request_type'];

export const REASON_MIN = 5;
export const REASON_MAX = 500;
export const NOTE_MAX = 1000;

export function returnStatusLabel(status) {
  return RETURN_STATUS_LABELS[status] || String(status ?? '');
}

export function requestTypeLabel(type) {
  return REQUEST_TYPE_LABELS[type] || String(type ?? '');
}

/** A known status filter value or 'all'. */
export function cleanStatusFilter(value) {
  return RETURN_STATUS_FILTERS.some((f) => f.value === value) ? value : 'all';
}

/** A known type filter value or 'all'. */
export function cleanTypeFilter(value) {
  return REQUEST_TYPE_FILTERS.some((f) => f.value === value) ? value : 'all';
}

/** A known sort field, else 'created_at'. */
export function cleanSortField(value) {
  return RETURN_SORT_FIELDS.includes(value) ? value : 'created_at';
}

/** Statuses a staff member may move this request to. A cancellation has no item to receive. */
export function allowedNextStatuses(request) {
  const moves = STAFF_MOVES[request?.status] || [];
  if (request?.request_type === 'return') return [...moves];
  return moves.filter((s) => s !== 'item_received');
}

/** Rejecting needs the admin decision written down. */
export function needsReason(toStatus) {
  return toStatus === 'rejected';
}

/** @returns {{ valid: boolean, errors: Record<string,string> }} */
export function validateDecision(request, toStatus, reason) {
  const errors = {};
  if (!allowedNextStatuses(request).includes(toStatus)) {
    errors.status = `This request cannot move from ${returnStatusLabel(request?.status)} to ${returnStatusLabel(toStatus)}.`;
  }
  const text = String(reason ?? '').trim();
  if (needsReason(toStatus) && text.length < REASON_MIN) errors.reason = `Write a reason of at least ${REASON_MIN} characters.`;
  if (text.length > REASON_MAX) errors.reason = `Keep the reason under ${REASON_MAX + 1} characters.`;
  return { valid: Object.keys(errors).length === 0, errors };
}

/** Item received is for approved RETURNS only. Stock is credited once. */
export function canReceiveItem(request) {
  return request?.request_type === 'return' && request?.status === 'approved';
}

/**
 * A refund may be started from an approved request (or a received return) and only while some money is still refundable.
 * @param {{ status?: string, request_type?: string }} request
 * @param {number} refundableMinor  order total minus refunds already processed or in progress
 */
export function canStartRefund(request, refundableMinor) {
  if (!Number.isSafeInteger(refundableMinor) || refundableMinor <= 0) return false;
  if (request?.request_type === 'return') return request.status === 'item_received' || request.status === 'approved';
  return request?.status === 'approved';
}

/** Money still open to refund, in paise. Failed refunds do not count. */
export function refundableMinor(order, refunds) {
  const total = Number(order?.total_minor);
  if (!Number.isSafeInteger(total)) return 0;
  let used = 0;
  for (const r of refunds || []) {
    if (r?.status === 'failed') continue;
    const n = Number(r?.amount_minor);
    if (Number.isSafeInteger(n) && n > 0) used += n;
  }
  return Math.max(total - used, 0);
}

/**
 * Turns "499", "499.5" or "499.50" into paise using string maths only. Returns null when it is not a money amount.
 * @param {string} text
 */
export function parseRupees(text) {
  const t = String(text ?? '').trim();
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
}

/**
 * @param {{ amountText: string, reason: string }} input
 * @param {number} maxMinor
 * @returns {{ valid: boolean, errors: Record<string,string>, value: { amount_minor: number|null, reason: string } }}
 */
export function validateRefund(input, maxMinor) {
  const errors = {};
  const amount = parseRupees(input?.amountText);
  if (amount === null || amount <= 0) errors.amount = 'Enter the amount in rupees, for example 499 or 499.50.';
  else if (amount > maxMinor) errors.amount = 'This is more than can still be refunded on this order.';
  const reason = String(input?.reason ?? '').trim();
  if (reason.length < REASON_MIN) errors.reason = `Write a reason of at least ${REASON_MIN} characters.`;
  else if (reason.length > REASON_MAX) errors.reason = `Keep the reason under ${REASON_MAX + 1} characters.`;
  return { valid: Object.keys(errors).length === 0, errors, value: { amount_minor: amount, reason } };
}

export function validateNote(text) {
  const note = String(text ?? '').trim();
  const errors = {};
  if (!note) errors.note = 'Write a note first.';
  else if (note.length > NOTE_MAX) errors.note = `Keep the note under ${NOTE_MAX + 1} characters.`;
  return { valid: Object.keys(errors).length === 0, errors, value: note };
}

/** Page rules: who sees which buttons. The database checks again. */
export function canManageReturns(permissions) {
  return Array.isArray(permissions) && permissions.includes('returns.manage');
}

export function canManageRefunds(permissions) {
  return Array.isArray(permissions) && permissions.includes('refunds.manage');
}

/**
 * Return window words for the details page. Eligibility itself is decided on the server from delivered_at (PART 5).
 * @param {string|null} deliveredAt ISO time
 * @param {string} requestedAt ISO time
 * @param {number} windowDays
 */
export function windowWords(deliveredAt, requestedAt, windowDays = 7) {
  const d = deliveredAt ? new Date(deliveredAt) : null;
  const r = requestedAt ? new Date(requestedAt) : null;
  if (!d || !r || Number.isNaN(d.getTime()) || Number.isNaN(r.getTime())) return 'Delivery date unknown.';
  const days = Math.floor((r.getTime() - d.getTime()) / 86400000);
  if (days < 0) return 'Requested before delivery.';
  return days <= windowDays
    ? `Requested ${days} day${days === 1 ? '' : 's'} after delivery (inside the ${windowDays}-day window).`
    : `Requested ${days} days after delivery (outside the ${windowDays}-day window).`;
}

// END OF FILE
