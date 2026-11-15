// @path: src/adapters/backend/supabase/admin-reports.js
/**
 * Analytics / Reports for the admin (PLAN_P8_analytics 006). One call to the database function admin_report_get of migration
 * 20261111001400; the database checks analytics.view and the second factor and repeats every rule. This file only passes the
 * arguments and returns the rows. Nothing is written. Merged into the `auth` repository in ./index.js (same pattern as
 * admin-payments.js). Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages.
 */
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const GROUPINGS = ['day', 'week', 'month'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function dateOrNull(value) {
  return typeof value === 'string' && DATE.test(value) ? value : null;
}

export function createAdminReportsRepository() {
  return {
    /**
     * @param {{ report: string, from?: string|null, to?: string|null, grouping?: string, includeDemo?: boolean }} args
     * @returns {Promise<{ report: string, from: string|null, to: string|null, grouping: string|null, include_demo: boolean, rows: object[] }>}
     */
    async getAdminReport({ report, from = null, to = null, grouping = 'day', includeDemo = false } = {}) {
      const data = unwrapCatalog(
        await getClient().rpc('admin_report_get', {
          p_report: String(report || ''),
          p_query: {
            from: dateOrNull(from),
            to: dateOrNull(to),
            grouping: GROUPINGS.includes(grouping) ? grouping : 'day',
            include_demo: includeDemo === true,
          },
        }),
      );
      return {
        report: data?.report ?? report,
        from: data?.from ?? null,
        to: data?.to ?? null,
        grouping: data?.grouping ?? null,
        include_demo: data?.include_demo === true,
        rows: Array.isArray(data?.rows) ? data.rows : [],
      };
    },
  };
}

// END OF FILE
