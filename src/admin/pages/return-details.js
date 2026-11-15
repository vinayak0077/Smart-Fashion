// @path: src/admin/pages/return-details.js
/**
 * Return details (PLAN_P8-E 013): one request for staff, opened as /admin/return-details.html?id=RETURN_ID.
 * Shows status, the request facts (type, reason, return window), the items with received/restocked state, the order link,
 * refunds and payments (read only), the customer, and the history. People with returns.manage / refunds.manage also get
 * the action panel. Everything goes through adminReturnService; the database repeats every rule.
 * Evidence photos are not shown here (the bucket is private).
 */
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminProductService } from '../../services/admin-product-service.js';
import { adminReturnService } from '../../services/admin-return-service.js';
import { canManageRefunds, canManageReturns, requestTypeLabel, returnStatusLabel, windowWords } from '../lib/return-model.js';
import { rupees } from '../lib/returns-csv.js';
import { createReturnActions } from '../components/return-actions.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/returns.css';

const LIST_URL = '/admin/returns.html';
const ORDER_URL = '/admin/order-details.html?id=';

const EVENT_LABELS = {
  return_requested: 'Request submitted',
  return_decision: 'Review step',
  return_received: 'Items received',
  return_refund_begin: 'Refund started',
  return_refund_abort: 'Refund did not go through',
  return_note: 'Staff note',
};
const ACTOR_LABELS = { customer: 'Customer', staff: 'Staff', system: 'System', webhook: 'Payment provider' };
const CONDITION_LABELS = { unopened: 'Unopened', good: 'Good', damaged: 'Damaged', not_as_described: 'Not as described' };

function money(minor) {
  const text = rupees(minor);
  if (text === '') return '';
  const [whole, paise] = text.split('.');
  const negative = whole.startsWith('-');
  return `${negative ? '-' : ''}₹${Number(negative ? whole.slice(1) : whole).toLocaleString('en-IN')}.${paise}`;
}

function dateTime(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

function words(value) {
  const text = String(value ?? '').replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function statusTone(status) {
  if (status === 'refunded' || status === 'approved' || status === 'item_received') return 'good';
  if (status === 'rejected') return 'bad';
  if (status === 'submitted' || status === 'under_review' || status === 'refund_processing') return 'warn';
  return 'neutral';
}

function facts(rows) {
  const dl = h('dl', { class: 'a-orders__facts' });
  for (const [label, value] of rows) {
    if (value === null || value === undefined || value === '') continue;
    dl.append(h('dt', {}, label), h('dd', {}, value));
  }
  return dl;
}

function panel(title, ...children) {
  return h('section', { class: 'a-orders__panel' }, [h('h2', { class: 'a-orders__heading' }, title), ...children]);
}

function table(caption, heads, rows, endCols = []) {
  const head = h('tr', {}, heads.map((t, i) => h('th', { scope: 'col', class: endCols.includes(i) ? 'a-orders__end' : '' }, t)));
  const body = rows.map((cells) =>
    h('tr', {}, cells.map((c, i) => h('td', { class: endCols.includes(i) ? 'a-orders__end' : '' }, c === null || c === undefined || c === '' ? '—' : c))),
  );
  return h('div', { class: 'a-orders__scroll' }, [h('table', { class: 'a-orders__table' }, [h('caption', { class: 'c-sr-only' }, caption), h('thead', {}, head), h('tbody', {}, body)])]);
}

function itemImage(item) {
  let src;
  try {
    src = item.image_path ? adminProductService.imageUrl(item.image_path) : '';
  } catch {
    src = '';
  }
  if (!src) return h('span', { class: 'a-orders__thumb a-orders__thumb--empty', 'aria-hidden': 'true' });
  return h('img', { class: 'a-orders__thumb', src, alt: '', width: 48, height: 48, loading: 'lazy' });
}

function eventTitle(event) {
  const meta = event.metadata && typeof event.metadata === 'object' ? event.metadata : {};
  if (event.event_type === 'return_decision' && meta.from_status && meta.to_status) {
    return `${returnStatusLabel(meta.from_status)} → ${returnStatusLabel(meta.to_status)}`;
  }
  if (event.event_type === 'return_refund_abort' && meta.to_status) return `Refund did not go through (back to ${returnStatusLabel(meta.to_status).toLowerCase()})`;
  return EVENT_LABELS[event.event_type] || words(event.event_type || 'Event');
}

function historyPanel(events) {
  const list = h('ol', { class: 'a-timeline__list' });
  const items = Array.isArray(events) ? events : [];
  if (items.length === 0) list.append(h('li', { class: 'a-timeline__empty' }, 'No history yet.'));
  for (const event of items) {
    list.append(
      h('li', { class: 'a-timeline__item' }, [
        h('p', { class: 'a-timeline__title' }, eventTitle(event)),
        h('p', { class: 'a-timeline__meta' }, `${dateTime(event.created_at)} · ${ACTOR_LABELS[event.actor_type] || 'System'} · ${event.visibility === 'customer' ? 'Customer can see this' : 'Staff only'}`),
        event.reason ? h('p', { class: 'a-timeline__text' }, String(event.reason)) : null,
      ]),
    );
  }
  return h('section', { class: 'a-timeline' }, [h('h2', { class: 'a-orders__heading' }, 'History'), list]);
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const perms = ctx.who?.permissions ?? [];
  const canReturns = canManageReturns(perms);
  const canRefunds = canManageRefunds(perms);
  const layout = mountAdminLayout({ ctx, title: 'Return details' });

  const returnId = new URLSearchParams(location.search).get('id') || '';
  const back = h('a', { class: 'a-orders__back', href: LIST_URL }, '← All returns');
  const status = h('p', { class: 'a-orders__status', role: 'status' });
  const body = h('div', { class: 'a-orders__details' });
  layout.content.append(back, status, body);

  if (!returnId) {
    status.textContent = 'No request was chosen. Go back to the list and open a request.';
    return;
  }

  let actions = null;

  function render(data) {
    const { request, order, items, events, refunds, payments } = data;
    document.title = `Return ${order.order_number} | Smart Fashion admin`;

    const header = h('header', { class: 'a-orders__header' }, [
      h('h2', { class: 'a-orders__title' }, `${requestTypeLabel(request.request_type)} request for order ${order.order_number}`),
      h('p', { class: 'a-orders__sub' }, `Requested ${dateTime(request.created_at)}`),
      h('p', { class: 'a-orders__badges' }, [badge(returnStatusLabel(request.status), statusTone(request.status)), badge(requestTypeLabel(request.request_type), 'neutral')]),
      request.status === 'refund_processing'
        ? h('p', { class: 'a-returns__notice', role: 'status' }, 'A refund is in progress. It is finished only when the payment provider confirms it.')
        : null,
    ]);

    const comment = request.customer_comment ?? request.comment ?? request.comments ?? request.details ?? '';
    const requestPanel = panel(
      'Request',
      facts([
        ['Type', requestTypeLabel(request.request_type)],
        ['Reason', words(request.reason_code)],
        ['Return window', windowWords(order.delivered_at, request.created_at, Number(data.window_days) || 7)],
        ['Requested refund', request.requested_amount_minor ? money(request.requested_amount_minor) : ''],
        ['Approved refund', request.approved_amount_minor ? money(request.approved_amount_minor) : ''],
        ['Reviewed', request.reviewed_at ? dateTime(request.reviewed_at) : ''],
        ['Closed', request.closed_at ? dateTime(request.closed_at) : ''],
        ['Order', h('a', { href: `${ORDER_URL}${order.id}` }, `Open order ${order.order_number}`)],
      ]),
      comment ? h('h3', { class: 'a-orders__subheading' }, 'Customer comment') : null,
      comment ? h('p', { class: 'a-returns__comment' }, String(comment)) : null,
    );

    const itemsPanel = panel(
      `Items (${items.length})`,
      table(
        'Items in this request',
        ['', 'Product', 'Size / colour', 'Qty', 'Price', 'Condition', 'Received', 'Back in stock'],
        items.map((i) => [
          itemImage(i),
          h('span', { class: 'a-orders__name' }, [h('span', {}, i.product_name), h('span', { class: 'a-orders__sub' }, `SKU ${i.sku}`)]),
          `${i.size} / ${i.color}`,
          `${i.quantity} of ${i.bought_quantity}`,
          money(i.unit_price_minor),
          i.item_condition ? CONDITION_LABELS[i.item_condition] || words(i.item_condition) : '',
          i.received_at ? dateTime(i.received_at) : 'Not yet',
          i.restocked_at ? h('span', { class: 'a-returns__ok' }, 'Yes') : h('span', { class: 'a-returns__no' }, 'No'),
        ]),
        [3, 4],
      ),
    );

    const moneyPanel = panel(
      'Payments and refunds',
      facts([
        ['Order total', money(order.total_minor)],
        ['Payment', `${words(order.payment_status)} (${order.payment_method === 'cod' ? 'Cash on delivery' : 'Online'})`],
        ['Still refundable', money(data.refundable_minor)],
      ]),
      payments?.length
        ? table('Payments', ['Date', 'Provider', 'Status', 'Amount'], payments.map((p) => [dateTime(p.paid_at), words(p.provider), words(p.status), money(p.amount_minor)]), [3])
        : h('p', { class: 'a-orders__hint' }, 'No payment records.'),
      refunds?.length
        ? table(
            'Refunds',
            ['Date', 'Status', 'Amount', 'Reason'],
            refunds.map((f) => [dateTime(f.processed_at || f.created_at), words(f.status), money(f.amount_minor), f.failure_reason ? `${f.reason || ''} (failed: ${f.failure_reason})` : f.reason || '']),
            [2],
          )
        : h('p', { class: 'a-orders__hint' }, 'No refunds yet.'),
    );

    const customerPanel = panel(
      'Customer',
      facts([
        ['Name', order.customer_name],
        ['Email', order.contact_email],
        ['Phone', order.contact_phone],
        ['Order placed', order.placed_at ? dateTime(order.placed_at) : ''],
        ['Delivered', order.delivered_at ? dateTime(order.delivered_at) : ''],
      ]),
    );

    if (actions) actions.update(data);
    else actions = createReturnActions({ data, canReturns, canRefunds, onChanged: load });

    body.replaceChildren(
      header,
      h('div', { class: 'a-orders__grid' }, [
        h('div', { class: 'a-orders__main' }, [requestPanel, itemsPanel, moneyPanel]),
        h('div', { class: 'a-orders__side' }, [actions.el, historyPanel(events), customerPanel]),
      ]),
    );
  }

  async function load() {
    status.textContent = 'Loading';
    try {
      const data = await adminReturnService.get(returnId);
      status.textContent = '';
      render(data);
    } catch (error) {
      status.textContent = `${userMessage(error)} Go back to the list, or reload the page.`;
    }
  }

  await load();
}

main();

// END OF FILE
