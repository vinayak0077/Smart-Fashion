// @path: src/services/admin-return-service.js
/**
 * adminReturnService (PLAN_P8-E 007): returns and refunds for the admin (permissions returns.view / returns.manage / refunds.manage,
 * checked by the database and the Edge Function). Pages call only this service. Nothing here can create "refunded" by itself:
 * a refund is made only by the create-refund Edge Function and counts as done only when that function says so.
 *   list(query)               -> { total, counts, rows }   query = toQuery(state) from table-state.js ({ page, pageSize, sortBy, sortDir, search,
 *                                filters: { status, type } }) or { search, status, type, sort: { field, direction }, page, pageSize }
 *   exportRows(query)         -> rows (at most 5000); the page turns them into CSV text (returns-csv.js)
 *   get(returnId)             -> { request, order, items, events, refunds, payments, window_days, refundable_minor }
 *   changeStatus(input)       -> { return_id, from_status, to_status }   input = { returnId, toStatus, reason?, request? }
 *                                (toStatus: under_review, approved, rejected, closed) throws VALIDATION_FAILED with details.errors = { status, reason }
 *   markReceived(input)       -> { return_id, status, restocked, not_restocked }   input = { returnId, items: [{ returnItemId, condition }] }
 *   startRefund(input)        -> { refund_id, status, amount_minor, provider_refund_id, order_payment_status, replay }
 *                                input = { returnId, amountText, reason, idempotencyKey, refundableMinor }   amountText is rupees typed by staff
 *                                throws VALIDATION_FAILED with details.errors = { amount, reason }
 *   addNote(returnId, note)   -> { return_id, event_id }   throws VALIDATION_FAILED with details.errors = { note }
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import {
  REASON_MAX, REASON_MIN, cleanSortField, cleanStatusFilter, cleanTypeFilter, needsReason, validateDecision, validateNote, validateRefund,
} from '../admin/lib/return-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STAFF_TARGETS = ['under_review', 'approved', 'rejected', 'closed'];
const CONDITIONS = ['unopened', 'good', 'damaged', 'not_as_described'];

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireId(id, what = 'a request') {
  if (!UUID.test(id || '')) fail({}, `Choose ${what} first.`);
}

/** Accepts the table-state query or the repository query and returns the repository query. */
function cleanQuery(query = {}) {
  const status = query.status ?? query.filters?.status;
  const type = query.type ?? query.filters?.type;
  const field = query.sort?.field ?? query.sortBy;
  const direction = query.sort?.direction ?? query.sortDir;
  return {
    search: sanitizeSearch(query.search || ''),
    status: cleanStatusFilter(status),
    type: cleanTypeFilter(type),
    sort: { field: cleanSortField(field), direction: direction === 'asc' ? 'asc' : 'desc' },
    page: query.page,
    pageSize: query.pageSize,
  };
}

export const adminReturnService = {
  async list(query = {}) {
    return getRepos().auth.listAdminReturns(cleanQuery(query));
  },

  async exportRows(query = {}) {
    return getRepos().auth.exportAdminReturns(cleanQuery(query));
  },

  async get(returnId) {
    requireId(returnId);
    return getRepos().auth.getAdminReturn(returnId);
  },

  async changeStatus(input = {}) {
    requireId(input.returnId);
    const toStatus = String(input.toStatus || '');
    const reason = String(input.reason ?? '').trim();
    if (input.request) {
      const check = validateDecision(input.request, toStatus, reason);
      if (!check.valid) fail(check.errors);
    } else {
      const errors = {};
      if (!STAFF_TARGETS.includes(toStatus)) errors.status = 'Choose a valid status.';
      if (needsReason(toStatus) && reason.length < REASON_MIN) errors.reason = `Write a reason of at least ${REASON_MIN} characters.`;
      if (reason.length > REASON_MAX) errors.reason = `Keep the reason under ${REASON_MAX + 1} characters.`;
      if (Object.keys(errors).length) fail(errors);
    }
    return getRepos().auth.changeAdminReturnStatus({ returnId: input.returnId, toStatus, reason: reason || null });
  },

  async markReceived(input = {}) {
    requireId(input.returnId);
    const list = Array.isArray(input.items) ? input.items : [];
    if (list.length < 1 || list.length > 50) fail({}, 'Choose the condition of every item.');
    const items = list.map((i) => {
      if (!UUID.test(i?.returnItemId || '') || !CONDITIONS.includes(i?.condition)) fail({}, 'Choose the condition of every item.');
      return { return_item_id: i.returnItemId, condition: i.condition };
    });
    return getRepos().auth.markAdminReturnReceived({ returnId: input.returnId, items });
  },

  /**
   * Step 1: the request moves to refund_processing (database). Step 2: the create-refund Edge Function (the only thing that makes a refund).
   * If step 2 fails for a reason other than a network problem, step 1 is undone, so the request does not stay stuck.
   * After a NETWORK error nothing is undone: the outcome is unknown, so the page must send the SAME idempotencyKey again.
   */
  async startRefund(input = {}) {
    requireId(input.returnId);
    if (!UUID.test(input.idempotencyKey || '')) fail({}, 'Please reopen the refund form and try again.');
    const check = validateRefund({ amountText: input.amountText, reason: input.reason }, Number(input.refundableMinor) || 0);
    if (!check.valid) fail(check.errors);
    const repo = getRepos().auth;
    const begun = await repo.beginAdminReturnRefund(input.returnId);
    try {
      return await repo.createAdminRefund({
        orderId: begun.order_id,
        returnRequestId: input.returnId,
        amountMinor: check.value.amount_minor,
        reason: check.value.reason,
        idempotencyKey: input.idempotencyKey,
      });
    } catch (error) {
      if (error?.code !== 'NETWORK') {
        try {
          await repo.abortAdminReturnRefund(input.returnId);
        } catch {
          // the page reloads the request and shows its real status
        }
      }
      throw error;
    }
  },

  async addNote(returnId, note) {
    requireId(returnId);
    const check = validateNote(note);
    if (!check.valid) fail(check.errors);
    return getRepos().auth.addAdminReturnNote(returnId, String(note).trim());
  },
};

// END OF FILE
