// @path: src/adapters/backend/supabase/admin-coupons.js
/**
 * Coupons for the admin (PLAN_P8_coupons 006). Every call goes through the database functions of migration 20261111000900;
 * they check coupons.manage and the second factor themselves. The discount itself is never calculated here (quote_cart does that).
 * Merged into the `auth` repository in ./index.js (same pattern as admin-support.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages.
 * ASSUMED, unchecked: unwrapCatalog maps the "CONFLICT_VERSION:" prefix to AppError CONFLICT_VERSION (inventory already relies on it).
 */
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const SORT_FIELDS = ['created_at', 'code', 'ends_at', 'starts_at', 'used_count'];
const FILTERS = ['all', 'active', 'scheduled', 'expired', 'disabled', 'used_up'];
const EXPORT_LIMIT = 5000;
const EMPTY_COUNTS = Object.fromEntries(FILTERS.map((f) => [f, 0]));

function toListArgs(query = {}, maxPageSize = 100) {
  return {
    search: String(query.search || '').slice(0, 80),
    filter: FILTERS.includes(query.filter) ? query.filter : 'all',
    sort: SORT_FIELDS.includes(query.sort?.field) ? query.sort.field : 'created_at',
    direction: query.sort?.direction === 'asc' ? 'asc' : 'desc',
    page: Math.max(Number(query.page) || 1, 1),
    page_size: Math.min(Math.max(Number(query.pageSize) || 25, 1), maxPageSize),
  };
}

export function createAdminCouponsRepository() {
  return {
    /**
     * One page of coupons. Each row: id, code, description, type, percent, amount_minor, min_order_minor, max_discount_minor,
     * starts_at, ends_at, usage_limit, per_user_limit, first_order_only, excludes_discounted_items, is_active, version, is_demo,
     * created_at, updated_at, used_count, state.
     * @returns {Promise<{ total: number, counts: Record<string, number>, rows: object[] }>}
     */
    async listAdminCoupons(query = {}) {
      const data = unwrapCatalog(await getClient().rpc('admin_coupons_list', { p_query: toListArgs(query) }));
      return { total: data?.total ?? 0, counts: { ...EMPTY_COUNTS, ...(data?.counts || {}) }, rows: data?.rows ?? [] };
    },

    /** Every row that matches (at most 5000), same row shape. */
    async exportAdminCoupons(query = {}) {
      const args = toListArgs({ ...query, page: 1, pageSize: EXPORT_LIMIT }, EXPORT_LIMIT);
      const data = unwrapCatalog(await getClient().rpc('admin_coupons_list', { p_query: args }));
      return data?.rows ?? [];
    },

    /** @returns {Promise<{ coupon: object, usage: { pending: number, redeemed: number, released: number, discount_redeemed_minor: number }, recent: object[] }>} */
    async getAdminCoupon(id) {
      const data = unwrapCatalog(await getClient().rpc('admin_coupon_get', { p_id: id }));
      return { coupon: data?.coupon ?? null, usage: data?.usage ?? {}, recent: data?.recent ?? [] };
    },

    /**
     * Create (id null) or edit (needs expectedVersion). `value` is validateCoupon().value from coupon-model.js.
     * @returns {Promise<{ id: string, version: number, created: boolean }>}
     * @throws {AppError} VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, CONFLICT_VERSION
     */
    async saveAdminCoupon({ id = null, expectedVersion = null, value }) {
      return unwrapCatalog(
        await getClient().rpc('admin_coupon_save', { p_id: id, p_expected_version: expectedVersion, p_data: value }),
      );
    },

    /** @returns {Promise<{ id: string, is_active: boolean, version: number, changed: boolean }>} */
    async setAdminCouponActive({ id, active, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_coupon_set_active', { p_id: id, p_active: active, p_expected_version: expectedVersion }),
      );
    },

    /** Only a coupon nobody has used. @returns {Promise<{ id: string, deleted: boolean }>} */
    async deleteAdminCoupon(id) {
      return unwrapCatalog(await getClient().rpc('admin_coupon_delete', { p_id: id }));
    },
  };
}

// END OF FILE
