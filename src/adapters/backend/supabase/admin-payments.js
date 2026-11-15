// @path: src/adapters/backend/supabase/admin-payments.js
/**
 * Payments for the admin (PLAN_P8_payments 006). Every call goes through the database functions of migration
 * 20261111001300; they check payments.view / payments.reconcile and the second factor themselves. Payment status is never
 * set here: only Cash on Delivery can be reconciled by staff, online payments come from the provider. Merged into the `auth`
 * repository in ./index.js (same pattern as admin-shipping.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages.
 * Versions: a payment has no version column; its version is updated_at in microseconds (returned as `version`).
 */
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const FILTERS = ['all', 'attention', 'pending', 'paid', 'failed', 'refunded', 'cod'];
const SORTS = ['created_at', 'amount_minor', 'paid_at', 'order_number', 'status'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function dateOrNull(value) {
  return typeof value === 'string' && DATE.test(value) ? value : null;
}

function toArgs(query = {}) {
  return {
    search: String(query.search || '').slice(0, 80),
    filter: FILTERS.includes(query.filter) ? query.filter : 'all',
    sort_by: SORTS.includes(query.sortBy) ? query.sortBy : 'created_at',
    sort_dir: query.sortDir === 'asc' ? 'asc' : 'desc',
    from: dateOrNull(query.from),
    to: dateOrNull(query.to),
    include_demo: query.includeDemo === true,
  };
}

export function createAdminPaymentsRepository() {
  return {
    /**
     * One page of payments with the count cards.
     * @returns {Promise<{ total: number, counts: Record<string, number>, rows: object[] }>}
     * row: id, order_id, order_number, customer_name, order_status, order_payment_status, provider, method, status, amount_minor,
     *      currency, provider_order_id, provider_payment_id, failure_code, failure_reason, paid_at, reconciled_at, created_at,
     *      refunded_minor, refund_open_minor, needs_attention, is_demo, version
     */
    async listAdminPayments(query = {}) {
      const args = {
        ...toArgs(query),
        page: Math.max(Number(query.page) || 1, 1),
        page_size: Math.min(Math.max(Number(query.pageSize) || 25, 1), 100),
      };
      const data = unwrapCatalog(await getClient().rpc('admin_payments_list', { p_query: args }));
      return { total: data?.total ?? 0, counts: data?.counts ?? {}, rows: data?.rows ?? [] };
    },

    /** Same filters, up to 5000 rows, for the CSV file. @returns {Promise<object[]>} */
    async exportAdminPayments(query = {}) {
      const args = { ...toArgs(query), export: true, page: 1, page_size: 5000 };
      const data = unwrapCatalog(await getClient().rpc('admin_payments_list', { p_query: args }));
      return data?.rows ?? [];
    },

    /**
     * One payment in full. The provider's raw webhook payload is never returned.
     * @returns {Promise<{ payment: object, order: object, attempts: object[], events: object[], refunds: object[], history: object[] }>}
     */
    async getAdminPayment(id) {
      return unwrapCatalog(await getClient().rpc('admin_payment_get', { p_id: id }));
    },

    /** @returns {Promise<{ collected_minor, online_collected_minor, cod_collected_minor, refunded_minor, pending_minor, failed_count, payment_count }>} */
    async getAdminPaymentsSummary(query = {}) {
      const { from, to, include_demo: includeDemo } = toArgs(query);
      return unwrapCatalog(await getClient().rpc('admin_payments_summary', { p_query: { from, to, include_demo: includeDemo } }));
    },

    /** outcome: collected | not_collected. @returns {Promise<{ id: string, status: string, version: number, changed: boolean }>} */
    async reconcileAdminPayment({ id, outcome, note, reference = null, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_payment_reconcile', {
          p_id: id,
          p_outcome: outcome,
          p_note: note,
          p_reference: reference,
          p_expected_version: expectedVersion,
        }),
      );
    },

    /** @returns {Promise<{ id: string, event_id: number }>} */
    async addAdminPaymentNote({ id, note, reference = null }) {
      return unwrapCatalog(await getClient().rpc('admin_payment_add_note', { p_id: id, p_note: note, p_reference: reference }));
    },
  };
}

// END OF FILE
