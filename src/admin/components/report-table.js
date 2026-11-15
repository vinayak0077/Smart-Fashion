// @path: src/admin/components/report-table.js
/**
 * Report table (PLAN_P8_analytics 012): draws the rows of one report with its columns, a totals row where the report has one,
 * and an honest empty message (never fake figures). It only draws what the database returned: numbers are formatted from
 * report-model.js (rupees from paise, one decimal for percent), never calculated here except the plain totals row.
 *   const table = createReportTable();
 *   table.update({ report, rows, grouping })   draw a report
 *   table.setMessage('Loading the report...')   show a message instead of the table (loading or an error)
 * Text cells are written with textContent through h(), so nothing from the database is ever read as HTML.
 */
import { h } from '../../core/dom.js';
import { displayRows, displayTotals, emptyReportMessage, reportColumns, reportLabel } from '../lib/report-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/analytics.css';

/** @returns {{ el: HTMLElement, update: (args: { report: string, rows: object[], grouping?: string }) => void, setMessage: (text: string) => void }} */
export function createReportTable() {
  const message = h('p', { class: 'a-analytics__message', role: 'status' });
  const scroller = h('div', { class: 'a-analytics__scroll' });
  const el = h('div', { class: 'a-analytics__table-wrap' }, [message, scroller]);
  message.hidden = true;
  scroller.hidden = true;

  function setMessage(text) {
    message.textContent = text || '';
    message.hidden = !text;
    scroller.hidden = Boolean(text) || scroller.childNodes.length === 0;
  }

  function update({ report, rows, grouping = 'day' } = {}) {
    const columns = reportColumns(report);
    const list = Array.isArray(rows) ? rows : [];
    if (!columns.length) {
      scroller.replaceChildren();
      setMessage('Choose one of the reports.');
      return;
    }
    if (list.length === 0) {
      scroller.replaceChildren();
      setMessage(emptyReportMessage(report));
      return;
    }

    const numeric = (column) => column.type !== 'text' && column.type !== 'date';
    const cellClass = (column) => (numeric(column) ? 'a-analytics__cell a-analytics__cell--num' : 'a-analytics__cell');
    const head = h('thead', {}, [
      h('tr', {}, columns.map((c) => h('th', { scope: 'col', class: numeric(c) ? 'a-analytics__head a-analytics__head--num' : 'a-analytics__head' }, c.label))),
    ]);
    const body = h(
      'tbody',
      {},
      displayRows(report, list, grouping).map((cells) => h('tr', { class: 'a-analytics__row' }, cells.map((text, i) => h('td', { class: cellClass(columns[i]) }, text)))),
    );
    const totals = displayTotals(report, list);
    const foot = totals
      ? h('tfoot', {}, [h('tr', { class: 'a-analytics__total' }, totals.map((text, i) => h(i === 0 ? 'th' : 'td', i === 0 ? { scope: 'row', class: 'a-analytics__cell' } : { class: cellClass(columns[i]) }, text)))])
      : null;

    scroller.replaceChildren(h('table', { class: 'a-analytics__table' }, [h('caption', { class: 'a-analytics__caption' }, `${reportLabel(report)}: ${list.length} ${list.length === 1 ? 'row' : 'rows'}`), head, body, foot]));
    setMessage('');
    scroller.hidden = false;
  }

  return { el, update, setMessage };
}

// END OF FILE
