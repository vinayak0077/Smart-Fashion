// @path: src/adapters/backend/supabase/admin-reviews.js
/**
 * Review moderation for the admin (PLAN_P8_reviews 006). Every call goes through the database functions of migration
 * 20261111001000; they check reviews.moderate and the second factor themselves, and write the audit rows.
 * The rating cache on products follows approved reviews through the existing trigger; this file never touches it.
 * Merged into the `auth` repository in ./index.js (same pattern as admin-coupons.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages.
 */
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const SORT_FIELDS = ['created_at', 'rating', 'status', 'product', 'customer'];
const FILTERS = ['all', 'pending', 'approved', 'hidden', 'rejected', 'low_rating'];
const COUNT_KEYS = ['all', 'pending', 'approved', 'hidden', 'rejected'];
const EXPORT_LIMIT = 5000;
const EMPTY_COUNTS = Object.fromEntries(COUNT_KEYS.map((f) => [f, 0]));

function toListArgs(query = {}, maxPageSize = 100, fullBody = false) {
  return {
    search: String(query.search || '').slice(0, 80),
    filter: FILTERS.includes(query.filter) ? query.filter : 'all',
    sort: SORT_FIELDS.includes(query.sort?.field) ? query.sort.field : 'created_at',
    direction: query.sort?.direction === 'asc' ? 'asc' : 'desc',
    page: Math.max(Number(query.page) || 1, 1),
    page_size: Math.min(Math.max(Number(query.pageSize) || 25, 1), maxPageSize),
    full_body: fullBody,
  };
}

export function createAdminReviewsRepository() {
  return {
    /**
     * One page of reviews (the text is cut to 600 characters). Each row: id, product_id, product_name, product_slug, rating,
     * title, body, status, customer_name, order_number, created_at, updated_at, edited_at, moderated_at, staff_note, version, is_demo.
     * @returns {Promise<{ total: number, counts: Record<string, number>, rows: object[] }>}
     */
    async listAdminReviews(query = {}) {
      const data = unwrapCatalog(await getClient().rpc('admin_reviews_list', { p_query: toListArgs(query) }));
      return { total: data?.total ?? 0, counts: { ...EMPTY_COUNTS, ...(data?.counts || {}) }, rows: data?.rows ?? [] };
    },

    /** Every row that matches (at most 5000), same row shape, with the full text. */
    async exportAdminReviews(query = {}) {
      const args = toListArgs({ ...query, page: 1, pageSize: EXPORT_LIMIT }, EXPORT_LIMIT, true);
      const data = unwrapCatalog(await getClient().rpc('admin_reviews_list', { p_query: args }));
      return data?.rows ?? [];
    },

    /** One review with its full text, plus a small product summary. @returns {Promise<{ review: object|null, product: object|null }>} */
    async getAdminReview(id) {
      const data = unwrapCatalog(await getClient().rpc('admin_review_get', { p_id: id }));
      return { review: data?.review ?? null, product: data?.product ?? null };
    },

    /**
     * Move a review to another state. Hide and reject need a reason (5 to 500 characters).
     * @returns {Promise<{ id: string, from_status: string, status: string, changed: boolean, version: number }>}
     * @throws {AppError} VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, CONFLICT_VERSION
     */
    async moderateAdminReview({ id, to, reason = null, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_review_moderate', {
          p_id: id,
          p_to: to,
          p_reason: reason,
          p_expected_version: expectedVersion,
        }),
      );
    },

    /** A private staff note (1 to 1000 characters); the state does not change. @returns {Promise<{ id: string, version: number }>} */
    async addAdminReviewNote({ id, note, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_review_add_note', { p_id: id, p_note: note, p_expected_version: expectedVersion }),
      );
    },
  };
}

// END OF FILE
