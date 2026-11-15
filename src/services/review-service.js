/**
 * reviewService (CONTRACTS section 4).
 * Submitting and editing go to the Edge Function submit-review (database function submit_review_tx): verified purchase only,
 * one review per product, an edit goes back to "pending" moderation (D16). Limits match review-form-state.js and the server:
 * title 100, text 10 to 2000 characters.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TITLE_MAX = 100;
const TEXT_MIN = 10;
const TEXT_MAX = 2000;

function checkKey(key) {
  if (typeof key !== 'string' || !UUID.test(key)) {
    throw new AppError('VALIDATION_FAILED', 'Please reload the page and try again.');
  }
}

function checkRating(rating) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new AppError('VALIDATION_FAILED', 'Choose a rating from 1 to 5 stars.', { field: 'rating' });
  }
}

function cleanInput(input) {
  if (typeof input?.productId !== 'string' || !input.productId) throw new AppError('NOT_FOUND');
  checkRating(input.rating);
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (body.length < TEXT_MIN) {
    throw new AppError('VALIDATION_FAILED', `Write at least ${TEXT_MIN} characters.`, { field: 'body' });
  }
  const title = typeof input.title === 'string' && input.title.trim() ? input.title.trim().slice(0, TITLE_MAX) : null;
  return { productId: input.productId, rating: input.rating, title, body: body.slice(0, TEXT_MAX) };
}

export const reviewService = {
  async listForProduct(productId, { page = 1 } = {}, opts = {}) {
    if (typeof productId !== 'string' || !productId) throw new AppError('NOT_FOUND');
    const safePage = Number.isInteger(page) && page >= 1 ? page : 1;
    return getRepos().review.listForProduct(productId, { page: safePage }, opts);
  },

  /** False for signed-out visitors (no server call). */
  async canReview(productId, opts = {}) {
    if (typeof productId !== 'string' || !productId) return false;
    const session = await getRepos().auth.getSession();
    if (!session) return false;
    return (await getRepos().review.canReview(productId, opts)) === true;
  },

  /**
   * @param {{ productId: string, rating: 1|2|3|4|5, title?: string, body: string }} input  body = the review text (validateReview().clean.text)
   * @param {string} idempotencyKey a uuid (crypto.randomUUID())
   * @returns {Promise<{ reviewId: string, status: string, edited: boolean, replay: boolean }>}
   */
  async submit(input = {}, idempotencyKey, opts = {}) {
    checkKey(idempotencyKey);
    return getRepos().review.submit(cleanInput(input), idempotencyKey, opts);
  },

  /** Edits the customer's review of this product (same input as submit). It goes back to "pending". */
  async edit(input = {}, idempotencyKey, opts = {}) {
    checkKey(idempotencyKey);
    return getRepos().review.edit(cleanInput(input), idempotencyKey, opts);
  },
};

// END OF FILE
