// @path: src/adapters/backend/supabase/admin-analytics.js
/**
 * Admin dashboard reads (PLAN_P7 026). Calls the database functions from migration 20261110000200; the database checks
 * the permission, this file only passes the arguments and returns the raw JSON. Merged into the `auth` repository in
 * ./index.js (DECISIONS_LOG P7-10) so no registry change is needed.
 */
import { getClient } from './client.js';
import { unwrap } from './errors.js';

export function createAdminAnalyticsRepository() {
  return {
    /** @param {{ from: string, to: string, includeDemo?: boolean }} args days as YYYY-MM-DD (India) */
    async getDashboardSummary({ from, to, includeDemo = false }) {
      return unwrap(await getClient().rpc('admin_dashboard_summary', { p_from: from, p_to: to, p_include_demo: Boolean(includeDemo) }));
    },

    /** @param {{ includeDemo?: boolean }} [args] */
    async getDashboardAttention({ includeDemo = false } = {}) {
      return unwrap(await getClient().rpc('admin_dashboard_attention', { p_include_demo: Boolean(includeDemo) }));
    },
  };
}

// END OF FILE
