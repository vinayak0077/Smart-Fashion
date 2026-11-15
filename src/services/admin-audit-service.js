// @path: src/services/admin-audit-service.js
/**
 * adminAuditService (PLAN_P7 048): the read-only activity log.
 *   list(query) -> { rows, total }     query = toQuery(state) from src/admin/lib/table-state.js
 * Allowed sort fields: occurred_at, action, entity_type (anything else becomes occurred_at). Filters: entityType, action,
 * from, to (days as YYYY-MM-DD, India). With no sort chosen the newest entries come first.
 * The database refuses callers without audit.view; this service only checks and cleans the query.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { AUDIT_SORT_FIELDS, dayStartIso, nextDayStartIso, sanitizeSearch, sanitizeToken, shapeAuditRow } from '../admin/lib/audit-model.js';
import { normalizePageSize } from '../admin/lib/table-state.js';

export const adminAuditService = {
  async list(query = {}) {
    const filters = query.filters || {};
    let fromIso = null;
    let toIso = null;
    if (filters.from) {
      fromIso = dayStartIso(String(filters.from));
      if (!fromIso) throw new AppError('VALIDATION_FAILED', 'Please choose a valid "From" date.', { field: 'from' });
    }
    if (filters.to) {
      toIso = nextDayStartIso(String(filters.to));
      if (!toIso) throw new AppError('VALIDATION_FAILED', 'Please choose a valid "To" date.', { field: 'to' });
    }
    if (fromIso && toIso && Date.parse(fromIso) >= Date.parse(toIso)) {
      throw new AppError('VALIDATION_FAILED', 'The "From" date must not be after the "To" date.', { field: 'from' });
    }
    const sortChosen = AUDIT_SORT_FIELDS.includes(query.sortBy);
    const { rows, total } = await getRepos().auth.listAdminAuditLog({
      page: Math.max(Number.parseInt(query.page, 10) || 1, 1),
      pageSize: normalizePageSize(query.pageSize),
      sortBy: sortChosen ? query.sortBy : 'occurred_at',
      sortDir: sortChosen ? (query.sortDir === 'asc' ? 'asc' : 'desc') : 'desc',
      search: sanitizeSearch(query.search),
      entityType: sanitizeToken(filters.entityType),
      action: sanitizeToken(filters.action),
      fromIso,
      toIso,
    });
    return { rows: rows.map(shapeAuditRow), total };
  },
};

// END OF FILE
