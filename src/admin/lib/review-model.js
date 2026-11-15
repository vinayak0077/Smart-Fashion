// @path: src/admin/lib/review-model.js
// Pure rules for the admin Reviews module. No network, no page code.
// The browser only checks and explains. The database decides who may moderate and recalculates the public rating
// from APPROVED reviews only (D16); every moderation is checked and audited there.
// Column names are ASSUMED until Batch 2 matches them: id, product_id, product_name, rating, title, body, status,
// customer_name, order_number, created_at, updated_at, staff_note, version.

export const REVIEW_STATES = Object.freeze(['pending', 'approved', 'hidden', 'rejected']);

export const REVIEW_STATE_LABELS = Object.freeze({
  pending: 'Waiting for review',
  approved: 'Approved (public)',
  hidden: 'Hidden',
  rejected: 'Rejected',
});

export const REVIEW_FILTERS = Object.freeze(['all', 'pending', 'approved', 'hidden', 'rejected']);

export const REVIEW_FILTER_LABELS = Object.freeze({
  all: 'All reviews',
  pending: 'Waiting for review',
  approved: 'Approved',
  hidden: 'Hidden',
  rejected: 'Rejected',
});

export const REVIEW_RATING_FILTERS = Object.freeze(['all', '1', '2', '3', '4', '5']);

export const REVIEW_RATING_FILTER_LABELS = Object.freeze({
  all: 'Any rating',
  1: '1 star',
  2: '2 stars',
  3: '3 stars',
  4: '4 stars',
  5: '5 stars',
});

export const REVIEW_SORT_FIELDS = Object.freeze(['created_at', 'rating', 'product_name', 'status']);

export const MOVE_LABELS = Object.freeze({
  approved: 'Approve',
  hidden: 'Hide',
  rejected: 'Reject',
  pending: 'Send back to waiting',
});

export const REASON_MIN = 5;
export const REASON_MAX = 500;
export const NOTE_MIN = 3;
export const NOTE_MAX = 1000;
export const EXCERPT_MAX = 120;

const MOVES = Object.freeze({
  pending: ['approved', 'hidden', 'rejected'],
  approved: ['hidden', 'rejected', 'pending'],
  hidden: ['approved', 'rejected', 'pending'],
  rejected: ['approved', 'pending'],
});

export function reviewStateLabel(state) {
  return REVIEW_STATE_LABELS[state] || 'Unknown';
}

export function cleanFilter(v) {
  return REVIEW_FILTERS.includes(v) ? v : 'all';
}

export function cleanRatingFilter(v) {
  const s = v === null || v === undefined ? 'all' : String(v);
  return REVIEW_RATING_FILTERS.includes(s) ? s : 'all';
}

export function cleanSortField(v) {
  return REVIEW_SORT_FIELDS.includes(v) ? v : 'created_at';
}

/** The states a review may be moved to from its current state. Unknown state -> none. */
export function allowedMoves(status) {
  return MOVES[status] ? [...MOVES[status]] : [];
}

export function canMove(from, to) {
  return allowedMoves(from).includes(to);
}

/** Hiding or rejecting a review needs a short reason; the others do not. */
export function moveNeedsReason(to) {
  return to === 'hidden' || to === 'rejected';
}

function collapse(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

/** Check the reason typed for a move. Returns { ok, value, error }. A move that needs no reason accepts an empty one. */
export function validateReason(text, to) {
  const value = collapse(text);
  if (!moveNeedsReason(to) && value === '') return { ok: true, value: '', error: null };
  if (value.length < REASON_MIN) return { ok: false, value, error: `Write a reason of at least ${REASON_MIN} characters.` };
  if (value.length > REASON_MAX) return { ok: false, value, error: `Keep the reason under ${REASON_MAX} characters.` };
  return { ok: true, value, error: null };
}

/** Check a private staff note ("investigate"). Returns { ok, value, error }. Line breaks are kept. */
export function validateNote(text) {
  const value = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (value.length < NOTE_MIN) return { ok: false, value, error: `Write a note of at least ${NOTE_MIN} characters.` };
  if (value.length > NOTE_MAX) return { ok: false, value, error: `Keep the note under ${NOTE_MAX} characters.` };
  return { ok: true, value, error: null };
}

function wholeRating(rating) {
  const n = Number(rating);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

/** "★★★★☆" for 4. A bad rating gives an empty text. */
export function starsText(rating) {
  const n = wholeRating(rating);
  return n === null ? '' : '★'.repeat(n) + '☆'.repeat(5 - n);
}

/** "4 out of 5 stars" (the words a screen reader should hear). */
export function ratingWords(rating) {
  const n = wholeRating(rating);
  if (n === null) return '';
  return `${n} out of 5 star${n === 1 ? '' : 's'}`;
}

/** A short one-line preview of the review text. */
export function excerpt(text, max = EXCERPT_MAX) {
  const t = collapse(text);
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Who wrote it: name and order number. Never the email address. */
export function customerReference(row) {
  const r = row || {};
  const name = collapse(r.customer_name || r.full_name) || 'Customer';
  const order = collapse(r.order_number);
  return order ? `${name} (order ${order})` : name;
}

function toMs(v) {
  if (v === null || v === undefined || v === '') return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Plain alert words shown beside a review in the list. */
export function reviewFlags(row) {
  const r = row || {};
  const out = [];
  const rating = wholeRating(r.rating);
  if (rating !== null && rating <= 2) out.push('Low rating');
  const created = toMs(r.created_at);
  const updated = toMs(r.updated_at);
  if (created !== null && updated !== null && updated - created > 60000 && r.status === 'pending') out.push('Edited by the customer');
  if (collapse(r.staff_note)) out.push('Has a staff note');
  return out;
}

export function canModerateReviews(permissions) {
  return Array.isArray(permissions) && permissions.includes('reviews.moderate');
}
// END OF FILE
