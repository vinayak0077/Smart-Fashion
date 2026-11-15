// @path: src/services/admin-analytics-service.js
/**
 * adminAnalyticsService (PLAN_P7 026): the numbers on the admin dashboard.
 *   getSummary({ range: { from, to }, includeDemo? })  -> shaped summary (see src/admin/lib/dashboard-model.js)
 *   getAttention({ includeDemo? })                     -> { cards, total }
 * The database refuses callers without the permission; the pages only decide what to draw.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { validateCustomRange } from '../admin/lib/date-range.js';
import { shapeAttention, shapeSummary } from '../admin/lib/dashboard-model.js';

export const adminAnalyticsService = {
  async getSummary({ range, includeDemo = false } = {}) {
    const checked = validateCustomRange(range?.from, range?.to);
    if (!checked.ok) throw new AppError('VALIDATION_FAILED', checked.error, { field: 'range' });
    const raw = await getRepos().auth.getDashboardSummary({ from: checked.range.from, to: checked.range.to, includeDemo });
    return shapeSummary(raw);
  },

  async getAttention({ includeDemo = false } = {}) {
    return shapeAttention(await getRepos().auth.getDashboardAttention({ includeDemo }));
  },
};

// END OF FILE
