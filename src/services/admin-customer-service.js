// @path: src/services/admin-customer-service.js
/**
 * adminCustomerService (PLAN_P8_customers 007): customers for the admin (permissions customers.view / customers.manage,
 * checked by the database). Pages call only this service. The database repeats every rule.
 *   list(query)                 -> { total, counts, rows }   query = toQuery(state) from table-state.js ({ page, pageSize, sortBy, sortDir,
 *                                  search, filters: { filter } }) or { search, filter, sort: { field, direction }, page, pageSize }
 *   exportRows(query)           -> rows (at most 5000) for the report; the page turns them into CSV text (customers-csv.js)
 *   get(customerId)             -> { customer, addresses, orders, returns, tickets, deletion_requests, events }
 *   updateProfile(input)        -> { customer_id, name, phone, changed }   input = { customerId, name, phone? }
 *                                  throws VALIDATION_FAILED with details.errors = { name, phone }
 *   addNote(customerId, note)   -> { customer_id, event_id }   throws VALIDATION_FAILED with details.errors = { note }
 *   changeStatus(input)         -> { customer_id, from_status, to_status, changed }
 *                                  input = { customerId, toStatus, reason?, customer? }   (customer = the loaded customer, for an early check)
 *                                  throws VALIDATION_FAILED with details.errors = { status, reason }
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import {
  cleanStatusFilter,
  cleanSortField,
  validateNote,
  validateProfileEdit,
  validateStatusChange,
  needsReason,
  REASON_MIN,
  REASON_MAX,
} from '../admin/lib/customer-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUS_TARGETS = ['active', 'restricted', 'disabled'];

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireCustomer(id) {
  if (!UUID.test(id || '')) fail({}, 'Choose a customer first.');
}

/** The model returns messages as a list; the forms want one message per field. */
function toFieldErrors(list, field) {
  return { [field]: (list || [])[0] || 'Please check this field.' };
}

/** Accepts the table-state query or the repository query and returns the repository query. */
function cleanQuery(query = {}) {
  const filter = query.filter ?? query.filters?.filter;
  const field = query.sort?.field ?? query.sortBy;
  const direction = query.sort?.direction ?? query.sortDir;
  return {
    search: sanitizeSearch(query.search || ''),
    filter: cleanStatusFilter(filter) || 'all',
    sort: { field: cleanSortField(field), direction: direction === 'asc' ? 'asc' : 'desc' },
    page: query.page,
    pageSize: query.pageSize,
  };
}

export const adminCustomerService = {
  async list(query = {}) {
    return getRepos().auth.listAdminCustomers(cleanQuery(query));
  },

  async exportRows(query = {}) {
    return getRepos().auth.exportAdminCustomers(cleanQuery(query));
  },

  async get(customerId) {
    requireCustomer(customerId);
    return getRepos().auth.getAdminCustomer(customerId);
  },

  async updateProfile(input = {}) {
    requireCustomer(input.customerId);
    const check = validateProfileEdit({ name: input.name, phone: input.phone });
    if (!check.ok) {
      const errors = {};
      for (const message of check.errors) {
        errors[/phone/i.test(message) ? 'phone' : 'name'] ||= message;
      }
      fail(errors);
    }
    return getRepos().auth.updateAdminCustomerProfile({
      customerId: input.customerId,
      name: check.value.name,
      phone: check.value.phone || null,
    });
  },

  async addNote(customerId, note) {
    requireCustomer(customerId);
    const check = validateNote(note);
    if (!check.ok) fail(toFieldErrors(check.errors, 'note'));
    return getRepos().auth.addAdminCustomerNote(customerId, check.value);
  },

  async changeStatus(input = {}) {
    requireCustomer(input.customerId);
    const toStatus = String(input.toStatus || '');
    const reason = String(input.reason ?? '').trim();
    if (input.customer) {
      const check = validateStatusChange(input.customer, toStatus, reason);
      if (!check.ok) {
        const errors = {};
        for (const message of check.errors) {
          errors[/reason/i.test(message) ? 'reason' : 'status'] ||= message;
        }
        fail(errors);
      }
    } else {
      const errors = {};
      if (!STATUS_TARGETS.includes(toStatus)) errors.status = 'Choose a valid status.';
      if (needsReason(toStatus) && reason.length < REASON_MIN) errors.reason = `Write a reason of at least ${REASON_MIN} characters.`;
      if (reason.length > REASON_MAX) errors.reason = `Keep the reason under ${REASON_MAX + 1} characters.`;
      if (Object.keys(errors).length) fail(errors);
    }
    return getRepos().auth.setAdminCustomerStatus({ customerId: input.customerId, toStatus, reason: reason || null });
  },
};

// END OF FILE
