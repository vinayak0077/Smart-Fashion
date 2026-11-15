// @path: src/admin/components/inventory-history.js
/**
 * Inventory history (PLAN_P8-C 013):
 *   createInventoryHistory() -> { open(row), close() }   drawer with the adjustment history of one size, newest first, "Load more"
 *   createStockoutPanel({ days? }) -> { el, load() }     products whose sizes ran out often (2 or more times in the last 90 days)
 * Read only. Everything comes from adminInventoryService (inventory.view or inventory.manage, checked by the database).
 */
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminInventoryService } from '../../services/admin-inventory-service.js';
import { reasonLabel } from '../lib/inventory-model.js';
import { createAdminDrawer } from './drawer.js';
import '../../styles/components/basics.css';
import '../../styles/admin/inventory.css';

const PAGE_SIZE = 20;
const EDIT_URL = '/admin/product-edit.html?id=';

function when(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function day(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

function historyItem(entry) {
  const up = entry.delta > 0;
  return h('li', { class: 'a-inv__hist-item' }, [
    h('span', { class: `a-inv__delta ${up ? 'a-inv__delta--up' : 'a-inv__delta--down'}` }, `${up ? '+' : ''}${entry.delta}`),
    h('span', { class: 'a-inv__hist-body' }, [
      h('span', { class: 'a-inv__hist-reason' }, reasonLabel(entry.reason_key || entry.reason)),
      entry.note ? h('span', { class: 'a-inv__sub' }, entry.note) : null,
      h('span', { class: 'a-inv__sub' }, `${when(entry.created_at)} \u00B7 ${entry.actor_name || (entry.actor_id ? 'A staff member' : 'The system')}`),
    ]),
  ]);
}

export function createInventoryHistory() {
  const drawer = createAdminDrawer({ title: 'Stock history', id: 'inventory-history' });
  let row = null;
  let page = 1;
  let loaded = 0;
  let token = 0;

  function open(next) {
    row = next;
    page = 1;
    loaded = 0;
    token += 1;
    const mine = token;

    const summary = h('p', { class: 'a-inv__preview' });
    const list = h('ul', { class: 'a-inv__hist-list' });
    const message = h('p', { class: 'a-inv__message', role: 'alert' });
    message.hidden = true;
    const more = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Load more');
    more.hidden = true;
    const status = h('p', { class: 'a-inv__status', role: 'status' }, 'Loading...');

    async function loadPage() {
      more.disabled = true;
      message.hidden = true;
      try {
        const data = await adminInventoryService.history(row.variant_id, { page, pageSize: PAGE_SIZE });
        if (mine !== token) return;
        status.textContent = '';
        if (page === 1 && data.variant) {
          summary.textContent = `${data.variant.product_name} (${[data.variant.color, data.variant.size].filter(Boolean).join(' / ')}). On hand ${data.variant.on_hand}, held for orders ${data.variant.reserved}, available ${data.variant.available}.`;
        }
        for (const entry of data.rows) list.append(historyItem(entry));
        loaded += data.rows.length;
        if (data.total === 0) status.textContent = 'No stock changes have been recorded for this size yet.';
        more.hidden = loaded >= data.total;
      } catch (error) {
        if (mine !== token) return;
        status.textContent = '';
        message.textContent = userMessage(error);
        message.hidden = false;
      }
      more.disabled = false;
    }

    more.addEventListener('click', () => {
      page += 1;
      loadPage();
    });
    const close = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Close');
    close.addEventListener('click', () => drawer.close());

    drawer.setTitle(`Stock history: ${row.sku}`);
    drawer.setBody(h('div', { class: 'a-inv__form' }, [summary, status, list, message, more]));
    drawer.setActions([close]);
    drawer.open();
    loadPage();
  }

  return {
    open,
    close() {
      drawer.close();
    },
  };
}

/** @param {{ days?: number }} [options] */
export function createStockoutPanel({ days = 90 } = {}) {
  const body = h('div', { class: 'a-inv__panel-body' });
  const el = h('section', { class: 'a-inv__panel', 'aria-labelledby': 'a-inv-stockouts' }, [
    h('h2', { class: 'a-inv__heading', id: 'a-inv-stockouts' }, 'Products that run out often'),
    h('p', { class: 'a-inv__lead' }, `A size counts as "ran out" each time its stock dropped from above zero to zero. Showing products with 2 or more in the last ${days} days.`),
    body,
  ]);

  async function load() {
    body.replaceChildren(h('p', { class: 'a-inv__status', role: 'status' }, 'Loading...'));
    try {
      const rows = await adminInventoryService.stockouts({ days, minCount: 2, limit: 20 });
      if (rows.length === 0) {
        body.replaceChildren(h('p', { class: 'a-inv__status' }, `No product has run out more than once in the last ${days} days.`));
        return;
      }
      const head = h('tr', {}, ['Product', 'Times out', 'Sizes affected', 'Out now', 'Last time'].map((t) => h('th', { scope: 'col' }, t)));
      const bodyRows = rows.map((r) =>
        h('tr', {}, [
          h('td', {}, h('a', { href: `${EDIT_URL}${r.product_id}` }, r.product_name)),
          h('td', { class: 'a-inv__num' }, String(r.stockouts)),
          h('td', { class: 'a-inv__num' }, String(r.variants_affected)),
          h('td', { class: 'a-inv__num' }, String(r.out_now)),
          h('td', {}, day(r.last_stockout_at)),
        ]),
      );
      body.replaceChildren(
        h('div', { class: 'a-inv__scroll' }, h('table', { class: 'a-inv__table' }, [h('thead', {}, head), h('tbody', {}, bodyRows)])),
      );
    } catch (error) {
      body.replaceChildren(h('p', { class: 'a-inv__message', role: 'alert' }, userMessage(error)));
    }
  }

  return { el, load };
}

// END OF FILE
