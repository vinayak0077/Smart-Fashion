// @path: src/adapters/backend/supabase/admin-audit.js
/**
 * Activity log reads (PLAN_P7 047): READ-ONLY on the `audit_log` table. The database lets a person read it only with
 * the audit.view permission at aal2 (migration 20261031001200); nobody can change or delete rows (migration 001600).
 * The service has already checked and cleaned the query. Merged into the `auth` repository in ./index.js (P7-10).
 */
import { AUDIT_COLUMNS } from '../../../admin/lib/audit-model.js';
import { getClient } from './client.js';
import { unwrap } from './errors.js';

export function createAdminAuditRepository() {
  return {
    /**
     * @param {{ page: number, pageSize: number, sortBy: string, sortDir: 'asc'|'desc', search: string,
     *           entityType: string, action: string, fromIso: string|null, toIso: string|null }} query
     * @returns {Promise<{ rows: object[], total: number }>}
     */
    async listAdminAuditLog(query) {
      let request = getClient().from('audit_log').select(AUDIT_COLUMNS, { count: 'exact' });
      if (query.entityType) request = request.eq('entity_type', query.entityType);
      if (query.action) request = request.ilike('action', `%${query.action}%`);
      if (query.fromIso) request = request.gte('occurred_at', query.fromIso);
      if (query.toIso) request = request.lt('occurred_at', query.toIso);
      if (query.search) request = request.or(`action.ilike.*${query.search}*,entity_id.ilike.*${query.search}*`);
      const ascending = query.sortDir === 'asc';
      request = request.order(query.sortBy, { ascending }).order('id', { ascending });
      const from = (query.page - 1) * query.pageSize;
      const result = await request.range(from, from + query.pageSize - 1);
      const rows = unwrap(result);
      return { rows: rows ?? [], total: Number.isFinite(result.count) ? result.count : (rows ?? []).length };
    },
  };
}

// END OF FILE
