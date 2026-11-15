// @path: src/services/admin-support-service.js
/**
 * adminSupportService (PLAN_P8_support 007): the support inbox for the admin (permissions support.view / support.manage,
 * checked by the database). Pages call only this service. The database repeats every rule.
 *   list(query)                  -> { total, counts, rows }   query = toQuery(state) from table-state.js ({ page, pageSize, sortBy, sortDir,
 *                                   search, filters: { status, category } }) or { search, filter, category, sort: { field, direction }, page, pageSize }
 *   exportRows(query)            -> rows (at most 5000) for the report; the page turns them into CSV text (support-csv.js)
 *   get(requestId)               -> { request, order, messages, assignees }
 *   assign({ requestId, assigneeId })              -> { request_id, assigned_to, changed }   assigneeId '' or null = not assigned
 *   setPriority({ requestId, priority, request? }) -> { request_id, priority, changed }
 *   changeStatus({ requestId, toStatus, request? })-> { request_id, from_status, to_status, changed }
 *   addNote(requestId, note)     -> { request_id, message_id }   PRIVATE: throws VALIDATION_FAILED with details.errors = { note }
 *   reply({ requestId, text })   -> { request_id, message_id, status, email_status }   email_status 'queued' | 'not_sent'
 *                                   throws VALIDATION_FAILED with details.errors = { reply }
 * Validation errors: AppError('VALIDATION_FAILED', msg, { errors }) with keys assignee, priority, status, note, reply.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import {
  cleanCategoryFilter,
  cleanSortField,
  cleanStatusFilter,
  validateAssignee,
  validateNote,
  validatePriority,
  validateReply,
  validateStatusChange,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUS_LABELS,
} from '../admin/lib/support-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireRequest(id) {
  if (!UUID.test(id || '')) fail({}, 'Choose a request first.');
}

function firstError(list, fallback) {
  return (list || [])[0] || fallback;
}

/** Accepts the table-state query or the repository query and returns the repository query. */
function cleanQuery(query = {}) {
  const filter = query.filter ?? query.filters?.status ?? query.filters?.filter;
  const category = query.category ?? query.filters?.category;
  const field = query.sort?.field ?? query.sortBy;
  const direction = query.sort?.direction ?? query.sortDir;
  return {
    search: sanitizeSearch(query.search || ''),
    filter: cleanStatusFilter(filter) || 'all',
    category: cleanCategoryFilter(category) || 'all',
    sort: { field: cleanSortField(field), direction: direction === 'asc' ? 'asc' : 'desc' },
    page: query.page,
    pageSize: query.pageSize,
  };
}

export const adminSupportService = {
  async list(query = {}) {
    return getRepos().auth.listAdminSupport(cleanQuery(query));
  },

  async exportRows(query = {}) {
    return getRepos().auth.exportAdminSupport(cleanQuery(query));
  },

  async get(requestId) {
    requireRequest(requestId);
    return getRepos().auth.getAdminSupport(requestId);
  },

  async assign({ requestId, assigneeId = null } = {}) {
    requireRequest(requestId);
    const check = validateAssignee(assigneeId);
    if (!check.ok) fail({ assignee: firstError(check.errors, 'Choose a staff member.') });
    return getRepos().auth.assignAdminSupport({ requestId, assigneeId: check.value });
  },

  async setPriority({ requestId, priority, request } = {}) {
    requireRequest(requestId);
    const value = String(priority || '');
    if (request) {
      const check = validatePriority(request, value);
      if (!check.ok) fail({ priority: firstError(check.errors, 'Choose a priority.') });
    } else if (!SUPPORT_PRIORITIES.includes(value)) {
      fail({ priority: 'Choose a priority: low, normal or high.' });
    }
    return getRepos().auth.setAdminSupportPriority({ requestId, priority: value });
  },

  async changeStatus({ requestId, toStatus, request } = {}) {
    requireRequest(requestId);
    const value = String(toStatus || '');
    if (request) {
      const check = validateStatusChange(request, value);
      if (!check.ok) fail({ status: firstError(check.errors, 'Choose a valid status.') });
    } else if (!Object.prototype.hasOwnProperty.call(SUPPORT_STATUS_LABELS, value)) {
      fail({ status: 'Choose a valid status.' });
    }
    return getRepos().auth.setAdminSupportStatus({ requestId, toStatus: value });
  },

  async addNote(requestId, note) {
    requireRequest(requestId);
    const check = validateNote(note);
    if (!check.ok) fail({ note: firstError(check.errors, 'Write a note first.') });
    return getRepos().auth.addAdminSupportNote(requestId, check.value);
  },

  async reply({ requestId, text } = {}) {
    requireRequest(requestId);
    const check = validateReply(text);
    if (!check.ok) fail({ reply: firstError(check.errors, 'Write a reply first.') });
    return getRepos().auth.replyAdminSupport({ requestId, text: check.value });
  },
};

// END OF FILE
