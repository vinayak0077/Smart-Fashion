/**
 * review-form-state.js (PLAN_P6 009): checks for the review form (PART 5.10.11, D16). The server (submit-review) decides again:
 * only verified purchasers, one review per product per customer, an edit goes back to "pending".
 */

export const TITLE_MAX = 100;
export const TEXT_MIN = 10;
export const TEXT_MAX = 2000;

/**
 * @param {{ rating?: number|string, title?: string, text?: string }} values
 * @returns {{ ok: boolean, errors: Record<string,string>, clean: { rating: number, title: string, text: string } }}
 */
export function validateReview(values = {}) {
  const errors = {};
  const rating = Number(values.rating);
  const title = String(values.title || '').trim();
  const text = String(values.text || '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = 'Choose a rating from 1 to 5 stars.';
  if (title.length > TITLE_MAX) errors.title = `The title can be at most ${TITLE_MAX} characters.`;
  if (text.length < TEXT_MIN) errors.text = `Write at least ${TEXT_MIN} characters.`;
  else if (text.length > TEXT_MAX) errors.text = `Reviews can be at most ${TEXT_MAX} characters.`;
  return { ok: Object.keys(errors).length === 0, errors, clean: { rating: Number.isInteger(rating) ? rating : 0, title, text } };
}

/** Text under the form after a successful submit or edit (D16: nothing is public until a moderator approves it). */
export const REVIEW_PENDING_MESSAGE = 'Your review is awaiting moderation.';

/** @returns {string} the character counter text, e.g. "12 / 2000" */
export function textCounter(text) {
  return `${String(text || '').length} / ${TEXT_MAX}`;
}

// END OF FILE
