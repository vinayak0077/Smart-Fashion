// @path: src/adapters/backend/supabase/admin-staff.js
/**
 * Staff management (PLAN_P7 053).
 *   - Reading the list: a direct read of `staff_members` (+ the role name). The database lets only people with
 *     staff.manage read other people's rows (migration 20261031001200).
 *   - Changing staff: ONLY through the Edge Function admin-staff-actions (it needs the service key, and the database
 *     functions behind it apply the Owner rules and write the audit_log row). The browser cannot write staff_members.
 * Merged into the `auth` repository in ./index.js (P7-10).
 */
import { AppError } from '../../../core/errors.js';
import { STAFF_COLUMNS } from '../../../admin/lib/staff-model.js';
import { getClient } from './client.js';
import { unwrap } from './errors.js';

export function createAdminStaffRepository() {
  return {
    /** @returns {Promise<string|null>} the signed-in person's user id */
    async getAdminSelfId() {
      const { data } = await getClient().auth.getSession();
      return data?.session?.user?.id || null;
    },

    /**
     * @param {{ page: number, pageSize: number, sortBy: string, sortDir: 'asc'|'desc', search: string, role: string, status: string }} query
     * @returns {Promise<{ rows: object[], total: number }>}
     */
    async listAdminStaff(query) {
      let request = getClient().from('staff_members').select(STAFF_COLUMNS, { count: 'exact' });
      if (query.role) request = request.eq('roles.key', query.role);
      if (query.status === 'active') request = request.eq('is_active', true);
      if (query.status === 'disabled') request = request.eq('is_active', false);
      if (query.search) request = request.ilike('display_name', `%${query.search}%`);
      const ascending = query.sortDir === 'asc';
      request = request.order(query.sortBy, { ascending, nullsFirst: false }).order('user_id', { ascending });
      const from = (query.page - 1) * query.pageSize;
      const result = await request.range(from, from + query.pageSize - 1);
      const rows = unwrap(result);
      return { rows: rows ?? [], total: Number.isFinite(result.count) ? result.count : (rows ?? []).length };
    },

    /**
     * @param {{ action: 'invite'|'add'|'set_role'|'disable'|'enable', email?: string, user_id?: string, role_key?: string, display_name?: string }} body
     * @returns {Promise<{ user_id: string, role_key: string, is_active: boolean, changed: boolean }>}
     */
    async runAdminStaffAction(body) {
      const { data, error } = await getClient().functions.invoke('admin-staff-actions', { body });
      if (error) {
        let payload = null;
        try {
          payload = await error.context?.json?.();
        } catch {
          /* the answer was not JSON */
        }
        const server = payload?.error;
        if (server?.code) throw new AppError(server.code, server.message, server.details);
        throw new AppError('NETWORK', undefined, { reason: 'staff-action' });
      }
      if (data?.error?.code) throw new AppError(data.error.code, data.error.message, data.error.details);
      if (!data?.result) throw new AppError('SERVER_ERROR');
      return data.result;
    },
  };
}

// END OF FILE
