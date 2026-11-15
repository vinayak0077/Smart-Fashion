// @path: src/services/admin-order-service.js
/**
 * adminOrderService (PLAN_P8-D 007): orders for the admin (permissions orders.view / orders.manage, checked by the database).
 * Pages call only this service. The database repeats every rule; nothing here can mark an order paid.
 *   list(query)               -> { total, counts, rows }   query = toQuery(state) from table-state.js ({ page, pageSize, sortBy, sortDir, search,
 *                                filters: { filter } }) or { search, filter, sort: { field, direction }, page, pageSize }
 *   exportRows(query)         -> rows (at most 5000) for the report; the page turns them into CSV text (orders-csv.js)
 *   get(orderId)              -> { order, items, events, payments, refunds, returns }
 *   markViewed(orderId)       -> { order_id, first_viewed_at }
 *   changeStatus(input)       -> { order_id, from_status, to_status, changed, requested }
 *                                input = { orderId, toStatus, reason?, order? }   (order = the loaded order, for an early friendly check)
 *                                throws VALIDATION_FAILED with details.errors = { status, reason }
 *   setTracking(input)        -> { order_id, courier_name, tracking_number, tracking_url }
 *                                input = { orderId, carrier, number, url? }   throws VALIDATION_FAILED with details.errors = { carrier, number, url }
 *   addNote(orderId, note)    -> { order_id, event_id }   throws VALIDATION_FAILED with details.errors = { note }
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import { cleanFilter, cleanSortField, validateNote, validateStatusChange, validateTracking, needsReason, REASON_MIN, REASON_MAX } from '../admin/lib/order-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STAFF_TARGETS = ['confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled'];

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireOrder(id) {
  if (!UUID.test(id || '')) fail({}, 'Choose an order first.');
}

/** Accepts the table-state query or the repository query and returns the repository query. */
function cleanQuery(query = {}) {
  const filter = query.filter ?? query.filters?.filter;
  const field = query.sort?.field ?? query.sortBy;
  const direction = query.sort?.direction ?? query.sortDir;
  return {
    search: sanitizeSearch(query.search || ''),
    filter: cleanFilter(filter),
    sort: { field: cleanSortField(field), direction: direction === 'asc' ? 'asc' : 'desc' },
    page: query.page,
    pageSize: query.pageSize,
  };
}

export const adminOrderService = {
  async list(query = {}) {
    return getRepos().auth.listAdminOrders(cleanQuery(query));
  },

  async exportRows(query = {}) {
    return getRepos().auth.exportAdminOrders(cleanQuery(query));
  },

  async get(orderId) {
    requireOrder(orderId);
    return getRepos().auth.getAdminOrder(orderId);
  },

  async markViewed(orderId) {
    requireOrder(orderId);
    return getRepos().auth.markAdminOrderViewed(orderId);
  },

  async changeStatus(input = {}) {
    requireOrder(input.orderId);
    const toStatus = String(input.toStatus || '');
    const reason = String(input.reason ?? '').trim();
    if (input.order) {
      const check = validateStatusChange(input.order, toStatus, reason);
      if (!check.valid) fail(check.errors);
    } else {
      const errors = {};
      if (!STAFF_TARGETS.includes(toStatus)) errors.status = 'Choose a valid status.';
      if (needsReason(toStatus) && reason.length < REASON_MIN) errors.reason = `Write a reason of at least ${REASON_MIN} characters.`;
      if (reason.length > REASON_MAX) errors.reason = `Keep the reason under ${REASON_MAX + 1} characters.`;
      if (Object.keys(errors).length) fail(errors);
    }
    return getRepos().auth.changeAdminOrderStatus({ orderId: input.orderId, toStatus, reason: reason || null });
  },

  async setTracking(input = {}) {
    requireOrder(input.orderId);
    const check = validateTracking({ carrier: input.carrier, number: input.number, url: input.url });
    if (!check.valid) fail(check.errors);
    return getRepos().auth.setAdminOrderTracking({
      orderId: input.orderId,
      carrier: check.value.carrier,
      number: check.value.number,
      url: check.value.url || null,
    });
  },

  async addNote(orderId, note) {
    requireOrder(orderId);
    const check = validateNote(note);
    if (!check.valid) fail(check.errors);
    return getRepos().auth.addAdminOrderNote(orderId, String(note).trim());
  },
};

// END OF FILE
