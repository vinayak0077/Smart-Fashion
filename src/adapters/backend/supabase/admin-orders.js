// @path: src/adapters/backend/supabase/admin-orders.js
/**
 * Orders for the admin (PLAN_P8-D 006).
 * Every read and write goes through the database functions of migration 20261111000500 (they check orders.view / orders.manage
 * themselves). A status change is handed to transition_order inside the database: this file never writes order_status.
 * Merged into the `auth` repository in ./index.js (same pattern as admin-inventory.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages (FORBIDDEN, NOT_FOUND, VALIDATION_FAILED).
 */
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const SORT_FIELDS = ['placed_at', 'order_number', 'customer', 'total', 'order_status', 'payment_status'];
const FILTERS = [
  'all', 'new', 'awaiting_confirmation', 'processing', 'packed', 'shipped', 'delivered', 'cancelled',
  'payment_pending', 'payment_failed', 'return_requested', 'refund_pending', 'refunded', 'needs_attention',
];
const EXPORT_LIMIT = 5000;
const EMPTY_COUNTS = Object.fromEntries(FILTERS.map((f) => [f, 0]));

/** @param {object} [query] the service query -> the JSON the database function reads */
function toListArgs(query = {}, maxPageSize = 100) {
  return {
    search: String(query.search || '').slice(0, 80),
    filter: FILTERS.includes(query.filter) ? query.filter : 'all',
    sort: SORT_FIELDS.includes(query.sort?.field) ? query.sort.field : 'placed_at',
    direction: query.sort?.direction === 'asc' ? 'asc' : 'desc',
    page: Math.max(Number(query.page) || 1, 1),
    page_size: Math.min(Math.max(Number(query.pageSize) || 25, 1), maxPageSize),
  };
}

export function createAdminOrdersRepository() {
  return {
    /**
     * One page of orders.
     * @param {{ search?: string, filter?: string, sort?: { field?: string, direction?: 'asc'|'desc' }, page?: number, pageSize?: number }} [query]
     * @returns {Promise<{ total: number, counts: Record<string, number>, rows: Array<{ id: string, order_number: string, placed_at: string,
     *   customer_name: string, contact_email: string, item_count: number, total_minor: number, order_status: string, payment_status: string,
     *   payment_method: string, requires_attention: boolean, is_new: boolean, has_open_return: boolean, has_pending_refund: boolean }> }>}
     */
    async listAdminOrders(query = {}) {
      const data = unwrapCatalog(await getClient().rpc('admin_orders_list', { p_query: toListArgs(query) }));
      return { total: data?.total ?? 0, counts: { ...EMPTY_COUNTS, ...(data?.counts || {}) }, rows: data?.rows ?? [] };
    },

    /** Every row that matches the search and filter (at most 5000), same row shape as listAdminOrders. */
    async exportAdminOrders(query = {}) {
      const args = toListArgs({ ...query, page: 1, pageSize: EXPORT_LIMIT }, EXPORT_LIMIT);
      const data = unwrapCatalog(await getClient().rpc('admin_orders_list', { p_query: args }));
      return data?.rows ?? [];
    },

    /**
     * One order in full (staff view). Never includes the guest link hash.
     * @returns {Promise<{ order: object, items: object[], events: object[], payments: object[], refunds: object[], returns: object[] }>}
     * @throws {AppError} NOT_FOUND, FORBIDDEN
     */
    async getAdminOrder(orderId) {
      const data = unwrapCatalog(await getClient().rpc('admin_order_get', { p_order_id: orderId }));
      return {
        order: data?.order ?? null,
        items: data?.items ?? [],
        events: data?.events ?? [],
        payments: data?.payments ?? [],
        refunds: data?.refunds ?? [],
        returns: data?.returns ?? [],
      };
    },

    /** Clears the "new" mark. @returns {Promise<{ order_id: string, first_viewed_at: string }>} */
    async markAdminOrderViewed(orderId) {
      return unwrapCatalog(await getClient().rpc('admin_order_mark_viewed', { p_order_id: orderId }));
    },

    /**
     * Staff status change (the database calls transition_order).
     * @returns {Promise<{ order_id: string, from_status: string, to_status: string, changed: boolean, requested: boolean }>}
     * @throws {AppError} VALIDATION_FAILED (move not allowed, reason missing), FORBIDDEN, NOT_FOUND
     */
    async changeAdminOrderStatus({ orderId, toStatus, reason = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_order_change_status', { p_order_id: orderId, p_to_status: toStatus, p_reason: reason }),
      );
    },

    /** @returns {Promise<{ order_id: string, courier_name: string, tracking_number: string, tracking_url: string|null }>} */
    async setAdminOrderTracking({ orderId, carrier, number, url = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_order_set_tracking', { p_order_id: orderId, p_carrier: carrier, p_number: number, p_url: url }),
      );
    },

    /** Adds a staff-only note. @returns {Promise<{ order_id: string, event_id: number }>} */
    async addAdminOrderNote(orderId, note) {
      return unwrapCatalog(await getClient().rpc('admin_order_add_note', { p_order_id: orderId, p_note: note }));
    },
  };
}

// END OF FILE
