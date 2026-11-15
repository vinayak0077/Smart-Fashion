// @path: src/services/admin-staff-service.js
/**
 * adminStaffService (PLAN_P7 054): staff management for Owners (permission staff.manage).
 *   list(query)                         -> { rows, total }   rows shaped by shapeStaffRow()
 *   getSelfId()                         -> string|null
 *   invite({ email, role_key, display_name? })   sends an invitation email and adds the person as staff
 *   add({ user_id, role_key, display_name? })    adds an existing account as staff
 *   setRole(userId, roleKey)
 *   setActive(userId, active)           -> disable (false) or enable (true); disabling takes effect at once
 * Every change goes through the Edge Function admin-staff-actions; the Owner rules are enforced by the database
 * (only an Owner touches Owners, nobody changes their own role or disables themselves, the last Owner is protected).
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import { isUuid } from '../admin/lib/notification-model.js';
import { STAFF_SORT_FIELDS, firstError, isRoleKey, shapeStaffRow, validateAdd, validateInvite } from '../admin/lib/staff-model.js';
import { normalizePageSize } from '../admin/lib/table-state.js';

function fail(errors) {
  throw new AppError('VALIDATION_FAILED', firstError(errors) || 'Please check the form.', { errors });
}

export const adminStaffService = {
  async list(query = {}) {
    const filters = query.filters || {};
    const sortChosen = STAFF_SORT_FIELDS.includes(query.sortBy);
    const { rows, total } = await getRepos().auth.listAdminStaff({
      page: Math.max(Number.parseInt(query.page, 10) || 1, 1),
      pageSize: normalizePageSize(query.pageSize),
      sortBy: sortChosen ? query.sortBy : 'created_at',
      sortDir: sortChosen ? (query.sortDir === 'desc' ? 'desc' : 'asc') : 'asc',
      search: sanitizeSearch(query.search),
      role: isRoleKey(filters.role) ? filters.role : '',
      status: filters.status === 'active' || filters.status === 'disabled' ? filters.status : '',
    });
    return { rows: rows.map(shapeStaffRow), total };
  },

  async getSelfId() {
    return getRepos().auth.getAdminSelfId();
  },

  async invite(input) {
    const checked = validateInvite(input);
    if (!checked.ok) fail(checked.errors);
    return getRepos().auth.runAdminStaffAction({ action: 'invite', ...checked.value });
  },

  async add(input) {
    const checked = validateAdd(input);
    if (!checked.ok) fail(checked.errors);
    return getRepos().auth.runAdminStaffAction({ action: 'add', ...checked.value });
  },

  async setRole(userId, roleKey) {
    if (!isUuid(userId)) fail({ user_id: 'Choose a staff member first.' });
    if (!isRoleKey(roleKey)) fail({ role_key: 'Choose a role.' });
    return getRepos().auth.runAdminStaffAction({ action: 'set_role', user_id: userId, role_key: roleKey });
  },

  async setActive(userId, active) {
    if (!isUuid(userId)) fail({ user_id: 'Choose a staff member first.' });
    return getRepos().auth.runAdminStaffAction({ action: active ? 'enable' : 'disable', user_id: userId });
  },
};

// END OF FILE
