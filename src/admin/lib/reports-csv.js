// @path: src/admin/lib/reports-csv.js
// CSV export of one report, with the date range and the definition written at the top so the file explains itself.
// Pure: rows in, text out. Text cells that start with = + - @ are made safe against spreadsheet formulas (csvCell).
import { csvCell } from './payments-csv.js';
import { periodLabel, reportColumns, reportDefinition, reportLabel, totalsRow, usesDates } from './report-model.js';

function rupees(minor) {
  const n = Number(minor);
  return Number.isFinite(n) ? (n / 100).toFixed(2) : '';
}

/** Number cells are written plain (a negative number keeps its minus sign); text cells go through csvCell. */
function cell(value, type) {
  if (value === null || value === undefined) return '';
  if (type === 'money') return rupees(value);
  if (type === 'percent') {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(1) : '';
  }
  if (type === 'int') {
    const n = Number(value);
    return Number.isFinite(n) ? String(Math.round(n)) : '';
  }
  return csvCell(String(value));
}

function out(column, value, grouping, row) {
  return column.key === 'period' ? csvCell(periodLabel(row.period, grouping)) : cell(value, column.type);
}

/**
 * @param {string} report a key of REPORT_KEYS
 * @param {object[]} rows rows from adminReportService.get()
 * @param {{ from?: string, to?: string, grouping?: string, includeDemo?: boolean }} [options]
 * @returns {string} CSV text; lines end with \r\n. Money columns are in rupees (INR) with two decimals.
 */
export function reportCsv(report, rows = [], { from = '', to = '', grouping = 'day', includeDemo = false } = {}) {
  const columns = reportColumns(report);
  const lines = [['Report', reportLabel(report)].map(csvCell).join(',')];
  if (usesDates(report)) {
    lines.push(['From', from].map(csvCell).join(','), ['To', to].map(csvCell).join(','));
    lines.push(['Dates are', 'India calendar days, both ends included'].map(csvCell).join(','));
  }
  lines.push(['Demo data', includeDemo ? 'included' : 'left out'].map(csvCell).join(','));
  lines.push(['Definition', reportDefinition(report)].map(csvCell).join(','));
  lines.push('');
  lines.push(columns.map((c) => csvCell(c.type === 'money' ? `${c.label} (INR)` : c.label)).join(','));
  const list = Array.isArray(rows) ? rows : [];
  for (const row of list) {
    lines.push(columns.map((c) => out(c, row[c.key], grouping, row)).join(','));
  }
  const totals = totalsRow(report, list);
  if (totals) {
    lines.push(columns.map((c, i) => (i === 0 ? csvCell('Total') : c.key in totals ? cell(totals[c.key], c.type) : '')).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
// END OF FILE
