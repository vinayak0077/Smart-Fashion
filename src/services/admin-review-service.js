// @path: src/services/admin-review-service.js
/**
 * adminReviewService (PLAN_P8_reviews 007): review moderation for the admin (permission reviews.moderate, checked by the database).
 * Pages call only this service. The database repeats every rule and recalculates the public rating from approved reviews only.
 *   list(query)       -> { total, counts, rows }   query = { search, filter, sort, page, pageSize }
 *   exportRows(query) -> rows (at most 5000, full text); the page makes the CSV text (reviews-csv.js)
 *   get(id)           -> { review, product }
 *   moderate({ id, to, reason?, from?, expectedVersion? }) -> { id, from_status, status, changed, version }
 *                       throws VALIDATION_FAILED (details.errors = { reason }) when a hide/reject has no good reason
 *   addNote({ id, note, expectedVersion? })               -> { id, version }   private staff note ("investigate"), state unchanged
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import {
  REVIEW_STATES,
  canMove,
  cleanFilter,
  cleanSortField,
  validateNote,
  validateReason,
} from '../admin/lib/review-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// review-model.js calls the product sort "product_name"; the database function calls it "product".
const SORT_TO_DB = Object.freeze({ product_name: 'product' });

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check what you typed.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireReview(id) {
  if (!UUID.test(id || '')) fail({}, 'Choose a review first.');
}

function requireVersion(expectedVersion) {
  if (expectedVersion !== null && expectedVersion !== undefined && !Number.isInteger(expectedVersion)) {
    fail({}, 'Reload the review before saving it.');
  }
}

function cleanQuery(query = {}) {
  const filter = query.filter ?? query.filters?.status ?? query.filters?.filter;
  const field = cleanSortField(query.sort?.field ?? query.sortBy);
  const direction = query.sort?.direction ?? query.sortDir;
  return {
    search: sanitizeSearch(query.search || ''),
    filter: cleanFilter(filter),
    sort: { field: SORT_TO_DB[field] || field, direction: direction === 'asc' ? 'asc' : 'desc' },
    page: query.page,
    pageSize: query.pageSize,
  };
}

export const adminReviewService = {
  async list(query = {}) {
    return getRepos().auth.listAdminReviews(cleanQuery(query));
  },

  async exportRows(query = {}) {
    return getRepos().auth.exportAdminReviews(cleanQuery(query));
  },

  async get(id) {
    requireReview(id);
    return getRepos().auth.getAdminReview(id);
  },

  async moderate({ id, to, reason = '', from = null, expectedVersion = null } = {}) {
    requireReview(id);
    if (!REVIEW_STATES.includes(to)) fail({}, 'Choose what to do with this review.');
    if (from && from !== to && !canMove(from, to)) fail({}, 'This review cannot be moved to that state.');
    requireVersion(expectedVersion);
    const check = validateReason(reason, to);
    if (!check.ok) fail({ reason: check.error });
    return getRepos().auth.moderateAdminReview({
      id,
      to,
      reason: check.value === '' ? null : check.value,
      expectedVersion: expectedVersion ?? null,
    });
  },

  async addNote({ id, note, expectedVersion = null } = {}) {
    requireReview(id);
    requireVersion(expectedVersion);
    const check = validateNote(note);
    if (!check.ok) fail({ note: check.error });
    return getRepos().auth.addAdminReviewNote({ id, note: check.value, expectedVersion: expectedVersion ?? null });
  },
};

// END OF FILE
