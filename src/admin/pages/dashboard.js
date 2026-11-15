// @path: src/admin/pages/dashboard.js
/**
 * Admin dashboard (PLAN_P7 027). Real numbers only, from the two database functions (via adminAnalyticsService):
 *   - "Needs attention": counts the person's role may see, each a link to the filtered list (Phase 8 pages).
 *   - Sales (only with analytics.view): stat cards, a daily chart (Chart.js, D32), top products, orders by status.
 * An empty database shows zeros and "No orders in this period": nothing is invented. Demo rows are hidden unless the
 * "Include demo data" box is ticked. The chart always has a table beside it for screen readers and as a fallback.
 */
import { createDateRangePicker } from '../components/date-range-picker.js';
import { createEmptyState } from '../components/empty-state.js';
import { createStatCard } from '../components/stat-card.js';
import { toast } from '../../components/toast.js';
import { prefersReducedMotion } from '../../core/a11y.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { formatMoney } from '../../core/money.js';
import { adminAnalyticsService } from '../../services/admin-analytics-service.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/dashboard.css';

function niceDay(day) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function cssColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function errorState(error, retry) {
  return h('div', { class: 'c-state c-state--error' }, [
    h('h2', { class: 'c-state__title' }, 'We could not load this'),
    h('p', { class: 'c-state__message' }, userMessage(error)),
    h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: retry }, 'Try again'),
  ]);
}

function loadingBlock() {
  return h('div', { class: 'a-dash__loading', role: 'status' }, [h('span', { class: 'c-skeleton c-skeleton--text' }), h('span', { class: 'c-sr-only' }, 'Loading')]);
}

function dailyTable(daily) {
  return h('div', { class: 'a-dash__table-wrap' }, [
    h('table', { class: 'a-dash__table' }, [
      h('caption', { class: 'c-sr-only' }, 'Orders and order value for each day'),
      h('thead', {}, [h('tr', {}, [h('th', { scope: 'col' }, 'Day'), h('th', { scope: 'col', class: 'a-dash__num' }, 'Orders'), h('th', { scope: 'col', class: 'a-dash__num' }, 'Order value')])]),
      h(
        'tbody',
        {},
        daily.map((d) => h('tr', {}, [h('th', { scope: 'row' }, niceDay(d.day)), h('td', { class: 'a-dash__num' }, String(d.orders)), h('td', { class: 'a-dash__num' }, formatMoney(Math.round(d.valueMinor)))])),
      ),
    ]),
  ]);
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Dashboard' });
  const permissions = new Set(ctx.who?.permissions ?? []);
  const canSeeSales = permissions.has('analytics.view');

  let includeDemo = false;
  let attentionTicket = 0;
  let salesTicket = 0;
  let chart = null;

  const demoBox = h('input', {
    type: 'checkbox',
    class: 'a-dash__demo-box',
    onChange: (event) => {
      includeDemo = event.target.checked;
      loadAttention();
      if (canSeeSales) loadSales();
    },
  });
  layout.setActions([h('label', { class: 'a-dash__demo' }, [demoBox, ' Include demo data'])]);

  // ---------- needs attention ----------
  const attentionBody = h('div', { class: 'a-dash__body' });
  layout.content.append(
    h('section', { class: 'a-dash__section', 'aria-labelledby': 'dash-attention' }, [h('h2', { class: 'a-dash__heading', id: 'dash-attention' }, 'Needs attention'), attentionBody]),
  );

  async function loadAttention() {
    const ticket = ++attentionTicket;
    attentionBody.replaceChildren(loadingBlock());
    try {
      const { cards, total } = await adminAnalyticsService.getAttention({ includeDemo });
      if (ticket !== attentionTicket) return;
      if (cards.length === 0) {
        attentionBody.replaceChildren(createEmptyState({ title: 'No queues for your role', message: 'Nothing on this page is waiting for you.' }));
        return;
      }
      attentionBody.replaceChildren(
        ...(total === 0 ? [h('p', { class: 'a-dash__note' }, 'All clear: nothing is waiting for you right now.')] : []),
        h('div', { class: 'a-dash__cards' }, cards.map((c) => createStatCard({ label: c.label, value: String(c.count), hint: c.hint, href: c.href }).el)),
      );
    } catch (error) {
      if (ticket !== attentionTicket) return;
      attentionBody.replaceChildren(errorState(error, loadAttention));
    }
  }

  // ---------- sales ----------
  const salesBody = h('div', { class: 'a-dash__body' });
  let picker = null;

  async function drawChart(canvas, noteEl, details, daily) {
    chart?.destroy();
    chart = null;
    try {
      const { default: Chart } = await import('chart.js/auto');
      const accent = cssColor('--color-accent');
      const muted = cssColor('--color-text-muted');
      const grid = cssColor('--color-border');
      chart = new Chart(canvas, {
        type: 'bar',
        data: {
          labels: daily.map((d) => niceDay(d.day)),
          datasets: [{ label: 'Order value', data: daily.map((d) => d.valueMinor / 100), backgroundColor: accent, borderRadius: 2 }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: prefersReducedMotion() ? false : undefined,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (item) => formatMoney(Math.round(item.parsed.y * 100)) } },
          },
          scales: {
            x: { ticks: { color: muted, maxRotation: 0, autoSkip: true }, grid: { display: false } },
            y: { beginAtZero: true, ticks: { color: muted, callback: (value) => formatMoney(Math.round(Number(value) * 100)) }, grid: { color: grid } },
          },
        },
      });
    } catch {
      canvas.hidden = true;
      noteEl.textContent = 'The chart could not be loaded. The table below has the same numbers.';
      noteEl.hidden = false;
      details.open = true;
    }
  }

  function renderSales(summary) {
    const cards = summary.metrics.map((m) =>
      createStatCard({ label: m.label, value: m.kind === 'money' ? formatMoney(Math.round(m.value)) : String(m.value), change: m.change }).el,
    );
    const parts = [
      h('p', { class: 'a-dash__note' }, `Compared with ${niceDay(summary.previousRange.from)} to ${niceDay(summary.previousRange.to)}. Order value counts confirmed, packed, shipped and delivered orders.`),
      h('div', { class: 'a-dash__cards' }, cards),
    ];
    if (summary.isEmpty) {
      parts.push(createEmptyState({ title: 'No orders in this period', message: 'Orders will appear here once customers place them. Try a longer date range.' }));
      salesBody.replaceChildren(...parts);
      chart?.destroy();
      chart = null;
      return;
    }
    const canvas = h('canvas', { role: 'img', 'aria-label': 'Bar chart of order value for each day in the selected range. The same numbers are in the table below.' });
    const chartNote = h('p', { class: 'a-dash__note' });
    chartNote.hidden = true;
    const details = h('details', { class: 'a-dash__details' }, [h('summary', {}, 'View the numbers as a table'), dailyTable(summary.daily)]);
    parts.push(
      h('div', { class: 'a-dash__panel' }, [h('h3', { class: 'a-dash__subheading' }, 'Order value by day'), h('div', { class: 'a-dash__chart' }, [canvas]), chartNote, details]),
      h('div', { class: 'a-dash__columns' }, [
        h('div', { class: 'a-dash__panel' }, [
          h('h3', { class: 'a-dash__subheading' }, 'Top products'),
          summary.topProducts.length === 0
            ? h('p', { class: 'a-dash__note' }, 'No products sold in this period.')
            : h(
                'ol',
                { class: 'a-dash__list' },
                summary.topProducts.map((p) => h('li', {}, [h('span', { class: 'a-dash__list-name' }, p.name), h('span', { class: 'a-dash__list-meta' }, `${p.units} sold, ${formatMoney(Math.round(p.valueMinor))}`)])),
              ),
        ]),
        h('div', { class: 'a-dash__panel' }, [
          h('h3', { class: 'a-dash__subheading' }, 'Orders by status'),
          h(
            'ul',
            { class: 'a-dash__list' },
            summary.statusCounts.map((s) => h('li', {}, [h('span', { class: 'a-dash__list-name' }, s.label), h('span', { class: 'a-dash__list-meta' }, String(s.count))])),
          ),
        ]),
      ]),
    );
    salesBody.replaceChildren(...parts);
    drawChart(canvas, chartNote, details, summary.daily);
  }

  async function loadSales() {
    const ticket = ++salesTicket;
    salesBody.replaceChildren(loadingBlock());
    try {
      const summary = await adminAnalyticsService.getSummary({ range: picker.getValue().range, includeDemo });
      if (ticket !== salesTicket) return;
      renderSales(summary);
    } catch (error) {
      if (ticket !== salesTicket) return;
      if (error?.details?.aborted !== true) toast.fromError(error);
      salesBody.replaceChildren(errorState(error, loadSales));
    }
  }

  if (canSeeSales) {
    picker = createDateRangePicker({ preset: 'last_30_days', onChange: () => loadSales() });
    layout.content.append(
      h('section', { class: 'a-dash__section', 'aria-labelledby': 'dash-sales' }, [
        h('div', { class: 'a-dash__section-head' }, [h('h2', { class: 'a-dash__heading', id: 'dash-sales' }, 'Sales'), picker.el]),
        salesBody,
      ]),
    );
    loadSales();
  }
  loadAttention();
}

main();

// END OF FILE
