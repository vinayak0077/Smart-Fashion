// @path: src/admin/pages/analytics.js
/**
 * Analytics / Reports (PLAN_P8_analytics 011): pick one of 12 reports, a date range (India days, both ends included) and day / week /
 * month grouping; see its plain definition and rules, the table with a totals row, and Export CSV.
 * Everything goes through adminReportService; the database checks analytics.view again and does all the arithmetic. This page only
 * formats numbers, writes labels and adds a totals row. Demo data is left out unless the box is ticked. Nothing is saved.
 */
import { toast } from '../../components/toast.js';
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminReportService } from '../../services/admin-report-service.js';
import { createDateRangePicker } from '../components/date-range-picker.js';
import { createReportTable } from '../components/report-table.js';
import { downloadTextFile } from '../lib/download-text.js';
import {
  defaultGrouping,
  GROUPING_LABELS,
  GROUPINGS,
  isGrouped,
  rangeWords,
  REPORT_KEYS,
  REPORT_LABELS,
  reportDefinition,
  reportLabel,
  usesDates,
} from '../lib/report-model.js';
import { reportCsv } from '../lib/reports-csv.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/analytics.css';

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Analytics' });

  let report = 'revenue';
  let grouping = 'day';
  let includeDemo = false;
  let range = null;
  let last = null; // the last report that loaded: { report, rows, from, to, grouping, includeDemo }
  let ticket = 0;

  const table = createReportTable();
  const definition = h('p', { class: 'a-analytics__definition' });
  const dates = h('p', { class: 'a-orders__hint', role: 'status' });
  const status = h('p', { class: 'a-orders__status', role: 'status' });

  const reportField = createFormField({
    label: 'Report',
    name: 'report',
    as: 'select',
    value: report,
    options: REPORT_KEYS.map((value) => ({ value, label: REPORT_LABELS[value] })),
    onInput: (value) => {
      if (!REPORT_KEYS.includes(value)) return;
      report = value;
      refreshControls();
      load();
    },
  });
  const groupingField = createFormField({
    label: 'Group by',
    name: 'grouping',
    as: 'select',
    value: grouping,
    options: GROUPINGS.map((value) => ({ value, label: GROUPING_LABELS[value] })),
    onInput: (value) => {
      if (!GROUPINGS.includes(value)) return;
      grouping = value;
      load();
    },
  });
  const demoBox = h('input', { type: 'checkbox', id: 'report-demo', class: 'a-analytics__check' });
  demoBox.addEventListener('change', () => {
    includeDemo = demoBox.checked;
    load();
  });
  const demoRow = h('div', { class: 'a-analytics__demo' }, [
    demoBox,
    h('label', { for: 'report-demo' }, 'Include demo data (sample records used for testing). Left out by default.'),
  ]);

  const picker = createDateRangePicker({
    preset: 'last_30_days',
    label: 'Date range',
    onChange: ({ range: next }) => {
      range = next;
      grouping = defaultGrouping(range.from, range.to);
      groupingField.setValue(grouping);
      load();
    },
  });
  range = picker.getValue().range;
  grouping = defaultGrouping(range.from, range.to);
  groupingField.setValue(grouping);

  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.disabled = true;
  exportBtn.addEventListener('click', () => {
    if (!last) return;
    try {
      const name = usesDates(last.report) ? `report-${last.report}-${last.from}-to-${last.to}.csv` : `report-${last.report}.csv`;
      downloadTextFile(name, reportCsv(last.report, last.rows, { from: last.from, to: last.to, grouping: last.grouping || 'day', includeDemo: last.includeDemo }), 'text/csv');
      toast.success(last.rows.length ? 'The CSV file was downloaded.' : 'The CSV file was downloaded (the report has no rows).');
    } catch (error) {
      toast.fromError(error);
    }
  });

  /** Shows only the controls the chosen report uses, and its plain words. */
  function refreshControls() {
    picker.el.hidden = !usesDates(report);
    groupingField.el.hidden = !isGrouped(report);
    definition.textContent = `${reportLabel(report)}. ${reportDefinition(report)}`;
  }

  async function load() {
    const mine = ++ticket;
    exportBtn.disabled = true;
    last = null;
    status.textContent = '';
    table.setMessage('Loading the report...');
    dates.textContent = usesDates(report) ? rangeWords(range?.from, range?.to) : 'This report shows the situation right now. Dates do not apply.';
    try {
      const data = await adminReportService.get({
        report,
        from: usesDates(report) ? range?.from : null,
        to: usesDates(report) ? range?.to : null,
        grouping,
        includeDemo,
      });
      if (mine !== ticket) return; // a newer choice was made while this one was loading
      last = { report, rows: data.rows, from: data.from, to: data.to, grouping: data.grouping, includeDemo: data.includeDemo };
      table.update({ report, rows: data.rows, grouping: data.grouping || 'day' });
      exportBtn.disabled = false;
      status.textContent = includeDemo ? 'Demo data is included in these numbers.' : '';
    } catch (error) {
      if (mine !== ticket) return;
      table.setMessage(`${userMessage(error)} The report could not be loaded.`);
    }
  }

  refreshControls();
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Reports built from your real saved orders, customers, stock and payments. Every report explains how its numbers are worked out. Money is in rupees. Nothing here can be changed.'),
    h('div', { class: 'a-analytics__controls' }, [reportField.el, picker.el, groupingField.el]),
    demoRow,
    h('div', { class: 'a-orders__toolbar' }, [exportBtn]),
    definition,
    dates,
    status,
    table.el,
  );
  await load();
}

main();

// END OF FILE
