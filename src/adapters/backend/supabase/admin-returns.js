// @path: src/adapters/backend/supabase/admin-returns.js
/**
 * Returns and refunds for the admin (PLAN_P8-E 006).
 * Reads and review steps go through the database functions of migration 20261111000600 (they check returns.view / returns.manage /
 * refunds.manage themselves). The money part goes through the create-refund Edge Function ONLY: this file never writes a refund,
 * a payment status or "refunded". Merged into the `auth` repository in ./index.js (same pattern as admin-orders.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages; callFunction() translates the Edge Function ones.
 */
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';
import { callFunction } from './functions.js';

const SORT_FIELDS = ['created_at', 'order_number', 'customer', 'status', 'request_type'];
const STATUSES = ['all', 'open', 'submitted', 'under_review', 'approved', 'rejected', 'item_received', 'refund_processing', 'refunded', 'closed'];
const TYPES = ['all', 'cancellation', 'return', 'refund'];
const EXPORT_LIMIT = 5000;
const EMPTY_COUNTS = Object.fromEntries(STATUSES.map((s) => [s, 0]));

/** @param {object} [query] the service query -> the JSON the database function reads */
function toListArgs(query = {}, maxPageSize = 100) {
  return {
    search: String(query.search || '').slice(0, 80),
    status: STATUSES.includes(query.status) ? query.status : 'all',
    type: TYPES.includes(query.type) ? query.type : 'all',
    sort: SORT_FIELDS.includes(query.sort?.field) ? query.sort.field : 'created_at',
    direction: query.sort?.direction === 'asc' ? 'asc' : 'desc',
    page: Math.max(Number(query.page) || 1, 1),
    page_size: Math.min(Math.max(Number(query.pageSize) || 25, 1), maxPageSize),
  };
}

export function createAdminReturnsRepository() {
  return {
    /**
     * One page of return requests.
     * @returns {Promise<{ total: number, counts: Record<string, number>, rows: Array<{ id: string, order_id: string, order_number: string,
     *   customer_name: string, contact_email: string, created_at: string, request_type: string, status: string, reason_code: string|null,
     *   item_count: number, requested_amount_minor: number|null, approved_amount_minor: number|null, has_pending_refund: boolean }> }>}
     */
    async listAdminReturns(query = {}) {
      const data = unwrapCatalog(await getClient().rpc('admin_returns_list', { p_query: toListArgs(query) }));
      return { total: data?.total ?? 0, counts: { ...EMPTY_COUNTS, ...(data?.counts || {}) }, rows: data?.rows ?? [] };
    },

    /** Every row that matches the search and filters (at most 5000), same row shape as listAdminReturns. */
    async exportAdminReturns(query = {}) {
      const args = toListArgs({ ...query, page: 1, pageSize: EXPORT_LIMIT }, EXPORT_LIMIT);
      const data = unwrapCatalog(await getClient().rpc('admin_returns_list', { p_query: args }));
      return data?.rows ?? [];
    },

    /**
     * One request in full (staff view).
     * @returns {Promise<{ request: object, order: object, items: object[], events: object[], refunds: object[], payments: object[],
     *   window_days: number|null, refundable_minor: number }>}
     * @throws {AppError} NOT_FOUND, FORBIDDEN
     */
    async getAdminReturn(returnId) {
      const data = unwrapCatalog(await getClient().rpc('admin_return_get', { p_return_id: returnId }));
      return {
        request: data?.request ?? null,
        order: data?.order ?? null,
        items: data?.items ?? [],
        events: data?.events ?? [],
        refunds: data?.refunds ?? [],
        payments: data?.payments ?? [],
        window_days: data?.window_days ?? null,
        refundable_minor: data?.refundable_minor ?? 0,
      };
    },

    /** @returns {Promise<{ return_id: string, from_status: string, to_status: string }>} */
    async changeAdminReturnStatus({ returnId, toStatus, reason = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_return_change_status', { p_return_id: returnId, p_to_status: toStatus, p_reason: reason }),
      );
    },

    /**
     * @param {{ returnId: string, items: Array<{ return_item_id: string, condition: string }> }} input
     * @returns {Promise<{ return_id: string, status: string, restocked: number, not_restocked: number }>}
     */
    async markAdminReturnReceived({ returnId, items }) {
      return unwrapCatalog(await getClient().rpc('admin_return_mark_received', { p_return_id: returnId, p_items: items }));
    },

    /** Step 1 of a refund: the request moves to refund_processing. Creates no refund. @returns {Promise<{ return_id: string, order_id: string, status: string, previous_status: string }>} */
    async beginAdminReturnRefund(returnId) {
      return unwrapCatalog(await getClient().rpc('admin_return_refund_begin', { p_return_id: returnId }));
    },

    /** Undo step 1 when no refund was started. @returns {Promise<{ return_id: string, status: string, reverted: boolean }>} */
    async abortAdminReturnRefund(returnId) {
      return unwrapCatalog(await getClient().rpc('admin_return_refund_abort', { p_return_id: returnId }));
    },

    /**
     * Step 2 of a refund: the create-refund Edge Function (needs refunds.manage). The same idempotencyKey never refunds twice.
     * @returns {Promise<{ refund_id: string, status: 'processed'|'processing', amount_minor: number, provider_refund_id: string|null, order_payment_status: string|null, replay: boolean }>}
     */
    async createAdminRefund({ orderId, returnRequestId, amountMinor, reason, idempotencyKey }) {
      const data = await callFunction('create-refund', {
        order_id: orderId,
        return_request_id: returnRequestId,
        amount_minor: amountMinor,
        reason,
        idempotency_key: idempotencyKey,
      });
      return data?.result;
    },

    /** Adds a staff-only note. @returns {Promise<{ return_id: string, event_id: number }>} */
    async addAdminReturnNote(returnId, note) {
      return unwrapCatalog(await getClient().rpc('admin_return_add_note', { p_return_id: returnId, p_note: note }));
    },
  };
}

// END OF FILE
