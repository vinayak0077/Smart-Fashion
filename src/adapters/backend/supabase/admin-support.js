// @path: src/adapters/backend/supabase/admin-support.js
/**
 * Support inbox for the admin (PLAN_P8_support 006).
 * Reads, assign, priority, status and private notes go through the database functions of migration 20261111000800 (they check
 * support.view / support.manage themselves). A REPLY to the customer goes through the Edge Function admin-support-reply, because
 * it must know whether the email provider is set up and must queue the email with the service-role key.
 * Merged into the `auth` repository in ./index.js (same pattern as admin-customers.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages (FORBIDDEN, NOT_FOUND, VALIDATION_FAILED).
 * ASSUMED, unchecked: the Edge Function error body is { error: { code, message, details } } or { code, message, details }.
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const SORT_FIELDS = ['last_message_at', 'created_at', 'ticket_number', 'name', 'status', 'priority', 'category'];
const FILTERS = ['all', 'unresolved', 'open', 'pending_staff', 'pending_customer', 'resolved', 'closed', 'unassigned', 'mine'];
const CATEGORIES = ['general', 'order', 'payment', 'shipping', 'return', 'product', 'account', 'other'];
const EXPORT_LIMIT = 5000;
const EMPTY_COUNTS = Object.fromEntries(FILTERS.map((f) => [f, 0]));

/** @param {object} [query] the service query -> the JSON the database function reads */
function toListArgs(query = {}, maxPageSize = 100) {
  return {
    search: String(query.search || '').slice(0, 80),
    filter: FILTERS.includes(query.filter) ? query.filter : 'all',
    category: CATEGORIES.includes(query.category) ? query.category : 'all',
    sort: SORT_FIELDS.includes(query.sort?.field) ? query.sort.field : 'last_message_at',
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

export function createAdminSupportRepository() {
  return {
    /**
     * One page of support requests.
     * @returns {Promise<{ total: number, counts: Record<string, number>, rows: Array<{ id: string, ticket_number: string, name: string,
     *   email: string, subject: string, category: string, status: string, priority: string, assigned_to: string|null,
     *   assignee_name: string|null, order_id: string|null, order_number: string|null, created_at: string,
     *   last_message_at: string, message_count: number, is_guest: boolean }> }>}
     */
    async listAdminSupport(query = {}) {
      const data = unwrapCatalog(await getClient().rpc('admin_support_list', { p_query: toListArgs(query) }));
      return { total: data?.total ?? 0, counts: { ...EMPTY_COUNTS, ...(data?.counts || {}) }, rows: data?.rows ?? [] };
    },

    /** Every row that matches the search and filters (at most 5000), same row shape as listAdminSupport. */
    async exportAdminSupport(query = {}) {
      const args = toListArgs({ ...query, page: 1, pageSize: EXPORT_LIMIT }, EXPORT_LIMIT);
      const data = unwrapCatalog(await getClient().rpc('admin_support_list', { p_query: args }));
      return data?.rows ?? [];
    },

    /**
     * One request in full (staff view), with private notes marked is_internal.
     * @returns {Promise<{ request: object, order: object|null, messages: object[], assignees: Array<{ id: string, name: string }> }>}
     * @throws {AppError} NOT_FOUND, FORBIDDEN
     */
    async getAdminSupport(requestId) {
      const data = unwrapCatalog(await getClient().rpc('admin_support_get', { p_request_id: requestId }));
      return {
        request: data?.request ?? null,
        order: data?.order ?? null,
        messages: data?.messages ?? [],
        assignees: data?.assignees ?? [],
      };
    },

    /** assigneeId null = not assigned. @returns {Promise<{ request_id: string, assigned_to: string|null, changed: boolean }>} */
    async assignAdminSupport({ requestId, assigneeId = null }) {
      return unwrapCatalog(await getClient().rpc('admin_support_assign', { p_request_id: requestId, p_assignee: assigneeId }));
    },

    /** @returns {Promise<{ request_id: string, priority: string, changed: boolean }>} */
    async setAdminSupportPriority({ requestId, priority }) {
      return unwrapCatalog(await getClient().rpc('admin_support_set_priority', { p_request_id: requestId, p_priority: priority }));
    },

    /** @returns {Promise<{ request_id: string, from_status: string, to_status: string, changed: boolean }>} */
    async setAdminSupportStatus({ requestId, toStatus }) {
      return unwrapCatalog(await getClient().rpc('admin_support_set_status', { p_request_id: requestId, p_to_status: toStatus }));
    },

    /** Private note. @returns {Promise<{ request_id: string, message_id: string }>} */
    async addAdminSupportNote(requestId, note) {
      return unwrapCatalog(await getClient().rpc('admin_support_add_note', { p_request_id: requestId, p_note: note }));
    },

    /**
     * Reply to the customer through the Edge Function (it checks whether email is set up and queues the email).
     * @returns {Promise<{ request_id: string, message_id: string, status: string, email_status: 'queued'|'not_sent' }>}
     * @throws {AppError} VALIDATION_FAILED, FORBIDDEN, NOT_FOUND
     */
    async replyAdminSupport({ requestId, text }) {
      const { data, error } = await getClient().functions.invoke('admin-support-reply', { body: { request_id: requestId, text } });
      if (error) throw await functionError(error);
      return data?.result ?? data;
    },
  };
}

// END OF FILE
