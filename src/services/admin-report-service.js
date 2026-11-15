// @path: src/services/admin-report-service.js
/**
 * adminReportService (PLAN_P8_analytics 007): the 12 admin reports (permission analytics.view, checked by the database).
 * Pages call only this service. The database repeats every rule and does all the arithmetic; this file only checks the request
 * and shapes the answer.
 *   get({ report, from, to, grouping, includeDemo }) -> { report, from, to, grouping, includeDemo, rows }
 *     report     one of REPORT_KEYS (src/admin/lib/report-model.js)
 *     from, to   YYYY-MM-DD India days, both included (not needed for low_stock). At most 731 days.
 *     grouping   day | week | month (a default fits the range when it is missing or unknown); only used by period reports
 * Validation failures throw VALIDATION_FAILED with details.errors = { field: message }.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { isGrouped, isReport, normalizeGrouping, rangeDays, usesDates } from '../admin/lib/report-model.js';

const MAX_DAYS = 731;
const MAX_DAYS_BY_DAY = 366;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

export const adminReportService = {
  async get({ report, from = null, to = null, grouping, includeDemo = false } = {}) {
    if (!isReport(report)) fail({ report: 'Choose one of the reports.' });

    let range = { from: null, to: null };
    if (usesDates(report)) {
      if (!DATE.test(from || '') || !DATE.test(to || '')) fail({ from: 'Choose a valid date range.' });
      const days = rangeDays(from, to);
      if (!days) fail({ to: 'The end date cannot be before the start date.' });
      if (days > MAX_DAYS) fail({ to: 'Choose at most two years.' });
      range = { from, to };
    }

    const chosen = isGrouped(report) ? normalizeGrouping(grouping, range.from, range.to) : null;
    if (chosen === 'day' && rangeDays(range.from, range.to) > MAX_DAYS_BY_DAY) {
      fail({ grouping: 'For more than a year, group by week or month.' });
    }

    const data = await getRepos().auth.getAdminReport({
      report,
      from: range.from,
      to: range.to,
      grouping: chosen || 'day',
      includeDemo: includeDemo === true,
    });
    return {
      report: data.report,
      from: data.from,
      to: data.to,
      grouping: data.grouping,
      includeDemo: data.include_demo === true,
      rows: data.rows,
    };
  },
};

// END OF FILE
