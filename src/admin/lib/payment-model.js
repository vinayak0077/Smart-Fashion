// @path: src/admin/lib/payment-model.js
// Pure helpers for the Payments admin page: status words, filters, refund and failure wording, reconcile rules, note check.
// Payment status comes only from the provider's verified answers and webhooks (stored by the server).
// Staff can reconcile Cash on Delivery and add private notes; nothing here changes an online payment.
// Real payments.status values in the database (migration 20261031000600): created, pending, paid, failed (matched in 8-L Batch 2).
import { formatRupees } from './shipping-model.js';

export const NOTE_MIN = 3;
export const NOTE_MAX = 500;
export const REFERENCE_MAX = 60;

export const PAYMENT_STATUS_LABELS = Object.freeze({
  created: 'Waiting for payment',
  pending: 'Waiting for payment',
  awaiting_confirmation: 'Cash on Delivery: waiting for staff',
  confirmed: 'Cash on Delivery: confirmed',
  authorized: 'Authorised',
  captured: 'Paid',
  paid: 'Paid',
  collected: 'Cash collected',
  failed: 'Failed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  partially_refunded: 'Partly refunded',
});

export const PAYMENT_FILTERS = Object.freeze(['all', 'attention', 'pending', 'paid', 'failed', 'refunded', 'cod']);

export const PAYMENT_FILTER_LABELS = Object.freeze({
  all: 'All payments',
  attention: 'Needs attention',
  pending: 'Waiting',
  paid: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
  cod: 'Cash on Delivery',
});

export const PROVIDER_LABELS = Object.freeze({ razorpay: 'Razorpay', cod: 'Cash on Delivery' });

const PAID = new Set(['captured', 'paid', 'collected', 'partially_refunded', 'refunded']);
const COD_OPEN = new Set(['created', 'pending', 'awaiting_confirmation', 'confirmed']);

/** Definitions printed next to the summary numbers, so nobody has to guess what a number means. */
export const SUMMARY_DEFINITIONS = Object.freeze({
  collected: 'Money received: online payments the provider confirmed, plus Cash on Delivery that staff marked as collected, paid in the chosen dates.',
  refunded: 'Refunds that finished in the chosen dates. A refund that is still processing is not counted.',
  net: 'Collected minus refunded. This is a payment total, not profit: it includes tax and delivery charges.',
  pending: 'Payments still waiting (online not yet confirmed, or Cash on Delivery not yet collected).',
  failed: 'Online payments the provider reported as failed.',
});

function titleCase(s) {
  const t = String(s ?? '').replace(/_/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

export function paymentStatusLabel(status) {
  return PAYMENT_STATUS_LABELS[status] || titleCase(status) || 'Unknown';
}

export function providerLabel(provider) {
  return PROVIDER_LABELS[String(provider ?? '').toLowerCase()] || titleCase(provider) || 'Unknown';
}

/** good | warn | bad | neutral, for the status badge. */
export function paymentTone(status) {
  if (['captured', 'paid', 'collected', 'confirmed'].includes(status)) return 'good';
  if (['failed'].includes(status)) return 'bad';
  if (['created', 'pending', 'awaiting_confirmation', 'authorized', 'partially_refunded'].includes(status)) return 'warn';
  return 'neutral';
}

export function isPaid(status) {
  return PAID.has(status);
}

export function isCod(row = {}) {
  return String(row.provider ?? '').toLowerCase() === 'cod' || String(row.method ?? '').toLowerCase() === 'cod';
}

/** True when staff should look at this payment (failed, or Cash on Delivery still open). */
export function needsAttention(row = {}) {
  if (row.status === 'failed') return true;
  return isCod(row) && (row.status === 'awaiting_confirmation');
}

/** Only Cash on Delivery can be reconciled by staff, and only while it is still open. */
export function canReconcile(row = {}) {
  return isCod(row) && COD_OPEN.has(row.status);
}

/** Last 6 characters of a provider id, for screens that should not show the whole id: "pay_Abc123XyZ45" -> "...3XyZ45". Short ids stay as they are. */
export function shortRef(value) {
  const s = String(value ?? '').trim();
  if (!s) return '';
  return s.length <= 8 ? s : `...${s.slice(-6)}`;
}

/** Refund state in plain words from the amounts (paise). */
export function refundWords(row = {}) {
  const paid = Number(row.amount_minor);
  const refunded = Number(row.refunded_minor ?? 0);
  if (!Number.isFinite(refunded) || refunded <= 0) return 'No refund';
  if (Number.isFinite(paid) && paid > 0 && refunded >= paid) return `Fully refunded (${formatRupees(refunded)})`;
  return Number.isFinite(paid) && paid > 0
    ? `Partly refunded (${formatRupees(refunded)} of ${formatRupees(paid)})`
    : `Refunded ${formatRupees(refunded)}`;
}

const FAILURE_WORDS = Object.freeze({
  payment_failed: 'The bank or card did not accept the payment.',
  card_declined: 'The card was declined.',
  insufficient_funds: 'There was not enough money in the account.',
  authentication_failed: 'The customer did not complete the bank check.',
  timeout: 'The customer did not finish paying in time.',
  expired: 'The payment window expired.',
  cancelled: 'The customer cancelled the payment.',
});

/**
 * Failure or reconciliation information in plain words. Uses a known code when there is one, else the provider's short reason.
 * Returns '' when the payment did not fail. Never returns anything but short text.
 */
export function failureWords(row = {}) {
  if (row.status !== 'failed' && !row.failure_code && !row.failure_reason) return '';
  const code = String(row.failure_code ?? '').toLowerCase();
  const reason = String(row.failure_reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (FAILURE_WORDS[code]) return FAILURE_WORDS[code];
  if (reason) return reason;
  return row.status === 'failed' ? 'The provider reported a failure without a reason.' : '';
}

/** Staff note or reconcile form -> { ok, errors, value: { note, reference } }. */
export function validatePaymentNote(form = {}, { noteRequired = true } = {}) {
  const errors = {};
  const note = String(form.note ?? '').trim().replace(/\s+/g, ' ');
  if (noteRequired && note.length < NOTE_MIN) errors.note = `Write at least ${NOTE_MIN} characters.`;
  else if (note.length > NOTE_MAX) errors.note = `Keep it under ${NOTE_MAX} characters.`;
  const reference = String(form.reference ?? '').trim().replace(/\s+/g, ' ');
  if (reference.length > REFERENCE_MAX) errors.reference = `Keep the reference under ${REFERENCE_MAX} characters.`;
  return { ok: Object.keys(errors).length === 0, errors, value: { note, reference } };
}

/** Summary { collected_minor, refunded_minor, pending_minor, failed_count } -> adds net_minor. Never negative-safe: net may be below 0. */
export function withNet(summary = {}) {
  const collected = Number(summary.collected_minor) || 0;
  const refunded = Number(summary.refunded_minor) || 0;
  return { ...summary, collected_minor: collected, refunded_minor: refunded, net_minor: collected - refunded };
}

/** Net money text: negative amounts keep their minus sign. */
export function formatNet(minor) {
  if (!Number.isInteger(minor)) return '';
  return minor < 0 ? `-${formatRupees(-minor)}` : formatRupees(minor);
}
// END OF FILE
