// @path: src/adapters/backend/supabase/admin-customers.js
/**
 * Customers for the admin (PLAN_P8_customers 006).
 * Reads, profile edits and notes go through the database functions of migration 20261111000700 (they check customers.view /
 * customers.manage themselves). A STATUS change goes through the Edge Function admin-customer-actions, because blocking the
 * login needs the service-role key; this file never writes account_status.
 * Merged into the `auth` repository in ./index.js (same pattern as admin-orders.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages (FORBIDDEN, NOT_FOUND, VALIDATION_FAILED).
 * ASSUMED, unchecked: the Edge Function error body is { error: { code, message, details } } or { code, message, details }.
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const SORT_FIELDS = ['created_at', 'name', 'email', 'order_count', 'lifetime_value', 'last_order_at'];
const FILTERS = ['all', 'active', 'restricted', 'disabled', 'deletion_requested', 'new_30d', 'has_orders', 'no_orders'];
const EXPORT_LIMIT = 5000;
const EMPTY_COUNTS = Object.fromEntries(FILTERS.map((f) => [f, 0]));

/** @param {object} [query] the service query -> the JSON the database function reads */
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

/** Turns a failed Edge Function call into an AppError with the server's own code and message. */
async function functionError(error) {
  let body;
  try {
    body = await error?.context?.json?.();
  } catch {
    body = null;
  }
  const e = body?.error || body || {};
  return new AppError(e.code || 'UNKNOWN', e.message || 'The request could not be completed.', e.details);
}

export function createAdminCustomersRepository() {
  return {
    /**
     * One page of customers.
     * @returns {Promise<{ total: number, counts: Record<string, number>, rows: Array<{ id: string, name: string, email: string,
     *   phone: string|null, created_at: string, account_status: string, order_count: number, lifetime_value_minor: number,
     *   last_order_at: string|null, deletion_requested: boolean, has_open_return: boolean, has_open_ticket: boolean }> }>}
     */
    async listAdminCustomers(query = {}) {
      const data = unwrapCatalog(await getClient().rpc('admin_customers_list', { p_query: toListArgs(query) }));
      return { total: data?.total ?? 0, counts: { ...EMPTY_COUNTS, ...(data?.counts || {}) }, rows: data?.rows ?? [] };
    },

    /** Every row that matches the search and filter (at most 5000), same row shape as listAdminCustomers. */
    async exportAdminCustomers(query = {}) {
      const args = toListArgs({ ...query, page: 1, pageSize: EXPORT_LIMIT }, EXPORT_LIMIT);
      const data = unwrapCatalog(await getClient().rpc('admin_customers_list', { p_query: args }));
      return data?.rows ?? [];
    },

    /**
     * One customer in full (staff view). Never includes passwords or tokens.
     * @returns {Promise<{ customer: object, addresses: object[], orders: object[], returns: object[], tickets: object[],
     *   deletion_requests: object[], events: object[] }>}
     * @throws {AppError} NOT_FOUND, FORBIDDEN
     */
    async getAdminCustomer(customerId) {
      const data = unwrapCatalog(await getClient().rpc('admin_customer_get', { p_customer_id: customerId }));
      return {
        customer: data?.customer ?? null,
        addresses: data?.addresses ?? [],
        orders: data?.orders ?? [],
        returns: data?.returns ?? [],
        tickets: data?.tickets ?? [],
        deletion_requests: data?.deletion_requests ?? [],
        events: data?.events ?? [],
      };
    },

    /** Name and phone only. @returns {Promise<{ customer_id: string, name: string, phone: string|null, changed: boolean }>} */
    async updateAdminCustomerProfile({ customerId, name, phone = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_customer_update_profile', { p_customer_id: customerId, p_name: name, p_phone: phone }),
      );
    },

    /** Staff-only note. @returns {Promise<{ customer_id: string, event_id: number }>} */
    async addAdminCustomerNote(customerId, note) {
      return unwrapCatalog(await getClient().rpc('admin_customer_add_note', { p_customer_id: customerId, p_note: note }));
    },

    /**
     * Account status change through the Edge Function (it also blocks or unblocks the login).
     * @returns {Promise<{ customer_id: string, from_status: string, to_status: string, changed: boolean }>}
     * @throws {AppError} VALIDATION_FAILED, FORBIDDEN, NOT_FOUND
     */
    async setAdminCustomerStatus({ customerId, toStatus, reason = null }) {
      const { data, error } = await getClient().functions.invoke('admin-customer-actions', {
        body: { action: 'set_status', customer_id: customerId, to_status: toStatus, reason },
      });
      if (error) throw await functionError(error);
      return data?.result ?? data;
    },
  };
}

// END OF FILE
