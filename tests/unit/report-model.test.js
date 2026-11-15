// @path: tests/unit/report-model.test.js
import { describe, expect, it } from 'vitest';
import { formatRupees } from '../../src/admin/lib/shipping-model.js';
import {
  averageOrderValue,
  COUNTED_ORDERS_RULE,
  defaultGrouping,
  displayRows,
  displayTotals,
  emptyReportMessage,
  formatCell,
  isGrouped,
  isReport,
  normalizeGrouping,
  percentOf,
  periodLabel,
  rangeDays,
  rangeWords,
  REPORT_COLUMNS,
  REPORT_DEFINITIONS,
  REPORT_KEYS,
  REPORT_LABELS,
  reportColumns,
  totalsRow,
  usesDates,
} from '../../src/admin/lib/report-model.js';

describe('report list', () => {
  it('has twelve reports, each with a label, a definition and columns', () => {
    expect(REPORT_KEYS.length).toBe(12);
    for (const key of REPORT_KEYS) {
      expect(REPORT_LABELS[key].length > 0).toBe(true);
      expect(REPORT_DEFINITIONS[key].length > 20).toBe(true);
      expect(REPORT_COLUMNS[key].length >= 2).toBe(true);
    }
  });
  it('knows which keys are reports and which follow dates', () => {
    expect(isReport('revenue')).toBe(true);
    expect(isReport('profit')).toBe(false);
    expect(usesDates('low_stock')).toBe(false);
    expect(usesDates('refunds')).toBe(true);
    expect(isGrouped('revenue')).toBe(true);
    expect(isGrouped('products')).toBe(false);
  });
  it('writes the counted-orders rule into the revenue definitions', () => {
    expect(REPORT_DEFINITIONS.revenue.includes(COUNTED_ORDERS_RULE)).toBe(true);
    expect(REPORT_DEFINITIONS.aov.includes('not cancelled')).toBe(true);
  });
  it('returns copies of the columns', () => {
    const a = reportColumns('revenue');
    a[0].label = 'X';
    expect(reportColumns('revenue')[0].label).toBe('Period');
    expect(reportColumns('nope')).toEqual([]);
  });
});

describe('dates and grouping', () => {
  it('counts days with both ends included', () => {
    expect(rangeDays('2026-11-01', '2026-11-01')).toBe(1);
    expect(rangeDays('2026-11-01', '2026-11-30')).toBe(30);
    expect(rangeDays('2026-11-30', '2026-11-01')).toBe(0);
    expect(rangeDays('x', '2026-11-01')).toBe(0);
  });
  it('picks a default grouping', () => {
    expect(defaultGrouping('2026-11-01', '2026-11-30')).toBe('day');
    expect(defaultGrouping('2026-08-01', '2026-11-01')).toBe('week');
    expect(defaultGrouping('2025-01-01', '2026-11-01')).toBe('month');
  });
  it('keeps a valid grouping and replaces an unknown one', () => {
    expect(normalizeGrouping('month', '2026-11-01', '2026-11-02')).toBe('month');
    expect(normalizeGrouping('year', '2026-11-01', '2026-11-02')).toBe('day');
  });
  it('writes period labels', () => {
    expect(periodLabel('2026-11-03', 'day')).toBe('2026-11-03');
    expect(periodLabel('2026-11-02T00:00:00+05:30', 'week')).toBe('Week of 2026-11-02');
    expect(periodLabel('2026-11-01', 'month')).toBe('Nov 2026');
    expect(periodLabel('odd', 'day')).toBe('odd');
  });
  it('describes a range in words', () => {
    expect(rangeWords('2026-11-01', '2026-11-30').includes('30 days')).toBe(true);
    expect(rangeWords('2026-11-01', '2026-11-01').includes('1 day')).toBe(true);
    expect(rangeWords('b', 'a')).toBe('Choose a valid date range.');
  });
});

describe('numbers', () => {
  it('averages order value to the nearest paisa and never divides by zero', () => {
    expect(averageOrderValue(10000, 3)).toBe(3333);
    expect(averageOrderValue(10000, 0)).toBe(0);
    expect(averageOrderValue('x', 2)).toBe(0);
  });
  it('works out percentages with one decimal', () => {
    expect(percentOf(1, 3)).toBe(33.3);
    expect(percentOf(5, 0)).toBe(0);
  });
  it('formats cells by type', () => {
    expect(formatCell(4900, 'money')).toBe(formatRupees(4900));
    expect(formatCell(-4900, 'money')).toBe(`-${formatRupees(4900)}`);
    expect(formatCell(12.34, 'percent')).toBe('12.3%');
    expect(formatCell(7, 'int')).toBe('7');
    expect(formatCell('abc', 'text')).toBe('abc');
  });
  it('shows a dash for a missing number, not a fake zero', () => {
    expect(formatCell(null, 'int')).toBe('-');
    expect(formatCell(undefined, 'money')).toBe('-');
    expect(formatCell('', 'percent')).toBe('-');
  });
});

describe('tables', () => {
  const rows = [
    { period: '2026-11-01', orders: 2, revenue_minor: 10000, refunded_minor: 0, net_minor: 10000 },
    { period: '2026-11-02', orders: 1, revenue_minor: 5000, refunded_minor: 2000, net_minor: 3000 },
  ];
  it('turns rows into display text with period labels', () => {
    const out = displayRows('revenue', rows, 'day');
    expect(out.length).toBe(2);
    expect(out[0][0]).toBe('2026-11-01');
    expect(out[1][3]).toBe(formatRupees(2000));
  });
  it('adds up only the columns marked as sums', () => {
    expect(totalsRow('revenue', rows)).toEqual({ orders: 3, revenue_minor: 15000, refunded_minor: 2000, net_minor: 13000 });
    expect(totalsRow('aov', [{ period: 'a', orders: 1, revenue_minor: 1, aov_minor: 1 }]).aov_minor).toBe(undefined);
    expect(totalsRow('low_stock', [{ available: 1 }])).toBe(null);
    expect(totalsRow('revenue', [])).toBe(null);
  });
  it('writes a total line that starts with the word Total', () => {
    const line = displayTotals('revenue', rows);
    expect(line[0]).toBe('Total');
    expect(line[1]).toBe('3');
    expect(displayTotals('low_stock', [{}])).toBe(null);
  });
  it('has words for an empty report', () => {
    expect(emptyReportMessage('revenue').includes('date range')).toBe(true);
    expect(emptyReportMessage('low_stock').includes('low-stock level')).toBe(true);
  });
});
// END OF FILE
