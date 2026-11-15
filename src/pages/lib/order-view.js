/**
 * order-view.js (PLAN_P5 016): pure helpers for the order confirmation page, the guest order view and the printable page.
 * No DOM, no network, no money maths: every amount is read from the order the server returned.
 *
 * Works on the Order shape of CONTRACTS section 3 (order_status, payment_status, payment_method, placed_at, confirmed_at,
 * shipped_at, delivered_at, cancelled_at, invoice_number, tracking). Own wording here on purpose: core/status-labels.js was not
 * available to me when this was written (DECISIONS_LOG P5-04).
 */

const ORDER_STATUS_TEXT = Object.freeze({
  pending_payment: 'Waiting for payment',
  awaiting_confirmation: 'Placed, waiting for confirmation',
  confirmed: 'Confirmed',
  processing: 'Being prepared',
  packed: 'Packed',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  expired: 'Expired (not paid in time)',
});

const PAYMENT_STATUS_TEXT = Object.freeze({
  unpaid: 'Not paid yet',
  pending: 'Payment being confirmed',
  paid: 'Paid',
  failed: 'Payment failed',
  partially_refunded: 'Partly refunded',
  refunded: 'Refunded',
});

/** order_status values where the order is confirmed or further along. */
const SETTLED = new Set(['confirmed', 'processing', 'packed', 'shipped', 'delivered']);

export function orderStatusText(status) {
  return ORDER_STATUS_TEXT[status] ?? 'Status unknown';
}

/** "Cash on Delivery" or the payment state in words. */
export function paymentText(order) {
  if (order?.payment_method === 'cod' && order?.payment_status !== 'paid' && order?.payment_status !== 'refunded') return 'Cash on Delivery: pay when it arrives';
  return PAYMENT_STATUS_TEXT[order?.payment_status] ?? 'Payment status unknown';
}

export function isSettled(order) {
  return SETTLED.has(order?.order_status);
}

/** True while the person could still pay this order again (same order, same reserved stock). */
export function canPayAgain(order) {
  return order?.order_status === 'pending_payment' && order?.payment_method === 'online';
}

/**
 * What the confirmation page should say and do.
 * @param {{ order_status?: string, payment_status?: string, payment_method?: string }|null} order
 * @returns {{ kind: 'paid'|'cod'|'awaiting_payment'|'payment_failed'|'cancelled'|'expired'|'unknown',
 *             title: string, message: string, tone: 'success'|'info'|'warning'|'error', shouldPoll: boolean }}
 */
export function confirmationView(order) {
  const status = order?.order_status;
  const pay = order?.payment_status;
  const cod = order?.payment_method === 'cod';

  if (!order || !status) {
    return { kind: 'unknown', title: 'We could not read this order', message: 'Please check your email for the confirmation, or look up your order.', tone: 'warning', shouldPoll: false };
  }
  if (status === 'cancelled') {
    return { kind: 'cancelled', title: 'This order was cancelled', message: 'If you paid, the refund goes back to your original payment method.', tone: 'warning', shouldPoll: false };
  }
  if (status === 'expired') {
    return { kind: 'expired', title: 'This order expired', message: 'It was not paid in time, so the items were released. You have not been charged for it. Please place a new order.', tone: 'warning', shouldPoll: false };
  }
  if (cod) {
    return { kind: 'cod', title: 'Thank you, your order is placed', message: 'Pay in cash when your order arrives. We will email you the details.', tone: 'success', shouldPoll: false };
  }
  if (SETTLED.has(status) || pay === 'paid') {
    return { kind: 'paid', title: 'Thank you, we received your payment', message: 'Your order is confirmed. We will email you the details.', tone: 'success', shouldPoll: false };
  }
  if (pay === 'failed') {
    return {
      kind: 'payment_failed',
      title: 'Your payment did not go through',
      message: 'Your order is saved for a short time. You can try paying again. Do not pay twice: if money left your account, we will settle it.',
      tone: 'error',
      shouldPoll: false,
    };
  }
  return {
    kind: 'awaiting_payment',
    title: 'We are confirming your payment',
    message: 'This usually takes a few seconds. Please keep this page open. Do not pay again.',
    tone: 'info',
    shouldPoll: true,
  };
}

/** Waits (ms) between checks while a payment is pending; the last entry is followed by a stop. About 2 minutes in total. */
export const POLL_DELAYS_MS = Object.freeze([2000, 3000, 5000, 5000, 8000, 8000, 10000, 10000, 15000, 15000, 15000, 15000, 20000]);

/** @param {number} attempt 0 for the first wait @returns {number|null} null means stop checking */
export function nextPollDelay(attempt) {
  return Number.isInteger(attempt) && attempt >= 0 && attempt < POLL_DELAYS_MS.length ? POLL_DELAYS_MS[attempt] : null;
}

const DAY_MS = 86400000;

function parseDate(value) {
  const t = value instanceof Date ? value.getTime() : Date.parse(String(value ?? ''));
  return Number.isFinite(t) ? new Date(t) : null;
}

/** "9 Nov 2026" in India time; '' for a missing or invalid date. */
export function formatOrderDate(value, timeZone = 'Asia/Kolkata') {
  const d = parseDate(value);
  if (!d) return '';
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(d);
}

/**
 * Expected delivery window, counted from the order date. The days come from the quote the person saw (min/max).
 * @returns {{ from: Date, to: Date }|null}
 */
export function deliveryRange(placedAt, minDays, maxDays) {
  const start = parseDate(placedAt);
  const min = Number(minDays);
  const max = Number(maxDays);
  if (!start || !Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min || max > 60) return null;
  return { from: new Date(start.getTime() + min * DAY_MS), to: new Date(start.getTime() + max * DAY_MS) };
}

/** "Expected 12 Nov to 14 Nov 2026" or '' when there is no range. */
export function deliveryRangeText(placedAt, minDays, maxDays, timeZone = 'Asia/Kolkata') {
  const range = deliveryRange(placedAt, minDays, maxDays);
  if (!range) return '';
  const day = (d) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone }).format(d);
  const full = formatOrderDate(range.to, timeZone);
  const a = day(range.from);
  const b = day(range.to);
  return a === b ? `Expected ${full}` : `Expected ${a} to ${full}`;
}

/**
 * Progress steps for the order page. A cancelled or expired order shows its own end state.
 * @returns {Array<{ key: string, label: string, done: boolean, at: string|null }>}
 */
export function progressSteps(order) {
  if (!order) return [];
  if (order.order_status === 'cancelled') {
    return [
      { key: 'placed', label: 'Placed', done: true, at: order.placed_at ?? null },
      { key: 'cancelled', label: 'Cancelled', done: true, at: order.cancelled_at ?? null },
    ];
  }
  if (order.order_status === 'expired') {
    return [
      { key: 'placed', label: 'Placed', done: true, at: order.placed_at ?? null },
      { key: 'expired', label: 'Expired', done: true, at: null },
    ];
  }
  const status = order.order_status;
  const confirmed = SETTLED.has(status);
  const shipped = status === 'shipped' || status === 'delivered';
  const delivered = status === 'delivered';
  return [
    { key: 'placed', label: 'Placed', done: true, at: order.placed_at ?? null },
    { key: 'confirmed', label: 'Confirmed', done: confirmed, at: order.confirmed_at ?? null },
    { key: 'shipped', label: 'Shipped', done: shipped, at: order.shipped_at ?? null },
    { key: 'delivered', label: 'Delivered', done: delivered, at: order.delivered_at ?? null },
  ];
}

/**
 * Title of the printable page. The invoice number exists only after shipping (PLAN_P5 decision b),
 * so before that the page is an "Order summary", never an invoice.
 */
export function printTitle(order) {
  const number = typeof order?.invoice_number === 'string' ? order.invoice_number.trim() : '';
  return number ? `Invoice ${number}` : 'Order summary';
}

/** The courier link for tracking, only when it is a web address. */
export function trackingLink(order) {
  const url = order?.tracking?.url;
  return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;
}

// END OF FILE
