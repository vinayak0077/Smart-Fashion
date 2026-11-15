// @path: src/admin/pages/order-details.js
/**
 * Order details (PLAN_P8-D 013): the whole order for staff, opened as /admin/order-details.html?id=ORDER_ID.
 * Shows status and alerts, items with price snapshots, totals, payment records, shipping and billing details,
 * tracking, coupon, related returns and refunds (read only), and the history. People with orders.manage also get the
 * action panel (move, tracking, note). Everything goes through adminOrderService; the database repeats every rule.
 * Opening an order clears its "new" mark. Customer contact details are shown because orders.view allows them.
 */
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminOrderService } from '../../services/admin-order-service.js';
import { adminProductService } from '../../services/admin-product-service.js';
import { canManageOrders, orderStatusLabel, paymentStatusLabel } from '../lib/order-model.js';
import { rupees } from '../lib/orders-csv.js';
import { createOrderActions } from '../components/order-actions.js';
import { createOrderTimeline } from '../components/order-timeline.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';

const LIST_URL = '/admin/orders.html';

function money(minor) {
  const text = rupees(minor);
  if (text === '') return '';
  const [whole, paise] = text.split('.');
  const negative = whole.startsWith('-');
  return `${negative ? '-' : ''}\u20B9${Number(negative ? whole.slice(1) : whole).toLocaleString('en-IN')}.${paise}`;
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

function orderTone(status) {
  if (status === 'delivered') return 'good';
  if (status === 'cancelled' || status === 'expired') return 'bad';
  if (status === 'pending_payment' || status === 'awaiting_confirmation') return 'warn';
  return 'neutral';
}

function paymentTone(status) {
  if (status === 'paid') return 'good';
  if (status === 'failed') return 'bad';
  if (status === 'unpaid' || status === 'pending') return 'warn';
  return 'neutral';
}

/** A labelled list of rows: [[label, value], ...]. Empty values are skipped. */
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

function addressBlock(address) {
  if (!address || typeof address !== 'object') return h('p', { class: 'a-orders__hint' }, 'No address saved.');
  const cityLine = [address.city, address.state, address.pincode].filter(Boolean).join(', ');
  return h('address', { class: 'a-orders__address' }, [
    address.full_name,
    address.phone ? h('span', {}, address.phone) : null,
    address.line1,
    address.line2,
    address.landmark ? `Landmark: ${address.landmark}` : null,
    cityLine,
    'India',
  ].filter(Boolean).map((line) => (typeof line === 'string' ? h('span', {}, line) : line)));
}

function safeLink(url, text) {
  try {
    if (new URL(url).protocol === 'https:') return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text);
  } catch {
    // fall through to plain text
  }
  return text;
}

function itemImage(item) {
  if (!item.image_path) return h('span', { class: 'a-orders__thumb a-orders__thumb--empty', 'aria-hidden': 'true' });
  let src;
  try {
    src = adminProductService.imageUrl(item.image_path);
  } catch {
    src = '';
  }
  if (!src) return h('span', { class: 'a-orders__thumb a-orders__thumb--empty', 'aria-hidden': 'true' });
  return h('img', { class: 'a-orders__thumb', src, alt: '', width: 48, height: 48, loading: 'lazy' });
}

function table(caption, heads, rows, endCols = []) {
  const head = h('tr', {}, heads.map((t, i) => h('th', { scope: 'col', class: endCols.includes(i) ? 'a-orders__end' : '' }, t)));
  const body = rows.map((cells) =>
    h('tr', {}, cells.map((c, i) => h('td', { class: endCols.includes(i) ? 'a-orders__end' : '' }, c === null || c === undefined || c === '' ? '\u2014' : c))),
  );
  return h('div', { class: 'a-orders__scroll' }, [h('table', { class: 'a-orders__table' }, [h('caption', { class: 'c-sr-only' }, caption), h('thead', {}, head), h('tbody', {}, body)])]);
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const canManage = canManageOrders(ctx.who?.permissions ?? []);
  const layout = mountAdminLayout({ ctx, title: 'Order details' });

  const orderId = new URLSearchParams(location.search).get('id') || '';
  const back = h('a', { class: 'a-orders__back', href: LIST_URL }, '\u2190 All orders');
  const status = h('p', { class: 'a-orders__status', role: 'status' });
  const body = h('div', { class: 'a-orders__details' });
  layout.content.append(back, status, body);

  if (!orderId) {
    status.textContent = 'No order was chosen. Go back to the list and open an order.';
    return;
  }

  const timeline = createOrderTimeline([]);
  let actions = null;
  let viewedMarked = false;

  function render(data) {
    const { order, items, events, payments, refunds, returns } = data;
    document.title = `Order ${order.order_number} | Smart Fashion admin`;

    const alerts = [];
    if (order.requires_attention) alerts.push(h('p', { class: 'a-orders__alert', role: 'status' }, `Needs attention${order.attention_reason ? `: ${order.attention_reason}` : ''}`));

    const header = h('header', { class: 'a-orders__header' }, [
      h('h2', { class: 'a-orders__title' }, `Order ${order.order_number}`),
      h('p', { class: 'a-orders__sub' }, `Placed ${dateTime(order.placed_at)}`),
      h('p', { class: 'a-orders__badges' }, [
        badge(orderStatusLabel(order.order_status), orderTone(order.order_status)),
        badge(paymentStatusLabel(order.payment_status), paymentTone(order.payment_status)),
        badge(order.payment_method === 'cod' ? 'Cash on delivery' : 'Online payment', 'neutral'),
      ]),
      ...alerts,
    ]);

    const itemsPanel = panel(
      `Items (${items.length})`,
      table(
        'Items in this order',
        ['', 'Product', 'Size / colour', 'Price', 'Qty', 'Line total'],
        items.map((i) => [
          itemImage(i),
          h('span', { class: 'a-orders__name' }, [h('span', {}, i.product_name), h('span', { class: 'a-orders__sub' }, `SKU ${i.sku}`)]),
          `${i.size} / ${i.color}`,
          money(i.unit_price_minor),
          String(i.quantity),
          money(i.line_subtotal_minor - (i.line_discount_minor || 0)),
        ]),
        [3, 4, 5],
      ),
    );

    const totalsPanel = panel(
      'Totals',
      facts([
        ['Subtotal', money(order.subtotal_minor)],
        ['Discount', order.discount_total_minor ? `-${money(order.discount_total_minor)}` : money(0)],
        ['Shipping', money(order.shipping_charge_minor)],
        ['Cash on delivery charge', order.cod_charge_minor ? money(order.cod_charge_minor) : ''],
        ['Total', money(order.total_minor)],
        ['Tax included in prices', money(order.tax_total_minor)],
        ['Coupon', order.coupon_code || ''],
        ['Shipping method', order.shipping_method || ''],
      ]),
    );

    const customerPanel = panel(
      'Customer',
      facts([
        ['Name', order.customer_name],
        ['Email', order.contact_email],
        ['Phone', order.contact_phone],
        ['Account', order.user_id ? 'Signed-in customer' : 'Guest checkout'],
      ]),
      h('h3', { class: 'a-orders__subheading' }, 'Shipping address'),
      addressBlock(order.shipping_address),
      h('h3', { class: 'a-orders__subheading' }, 'Billing address'),
      order.billing_address ? addressBlock(order.billing_address) : h('p', { class: 'a-orders__hint' }, 'Same as the shipping address.'),
    );

    const shipmentPanel = panel(
      'Shipment',
      order.tracking_number || order.courier_name
        ? facts([
            ['Courier', order.courier_name],
            ['Tracking number', order.tracking_number],
            ['Tracking link', order.tracking_url ? safeLink(order.tracking_url, 'Open tracking page') : ''],
            ['Shipped', order.shipped_at ? dateTime(order.shipped_at) : ''],
            ['Delivered', order.delivered_at ? dateTime(order.delivered_at) : ''],
          ])
        : h('p', { class: 'a-orders__hint' }, 'No tracking added yet.'),
      order.cancellation_reason ? facts([['Cancellation reason', order.cancellation_reason]]) : null,
    );

    const paymentPanel = panel(
      'Payments',
      h('p', { class: 'a-orders__hint' }, 'Payment status comes only from verified payment records. It cannot be changed here.'),
      payments.length
        ? table(
            'Payment records',
            ['Date', 'Provider', 'Method', 'Status', 'Amount', 'Note'],
            payments.map((p) => [dateTime(p.paid_at || p.created_at), words(p.provider), p.method ? words(p.method) : '', words(p.status), money(p.amount_minor), p.failure_reason || '']),
            [4],
          )
        : h('p', { class: 'a-orders__hint' }, 'No payment records.'),
    );

    const relatedPanel = panel(
      'Returns and refunds',
      returns.length
        ? table('Return requests', ['Date', 'Type', 'Status', 'Reason'], returns.map((r) => [dateTime(r.created_at), words(r.request_type), words(r.status), words(r.reason_code)]))
        : h('p', { class: 'a-orders__hint' }, 'No return or cancellation requests.'),
      refunds.length
        ? table('Refunds', ['Date', 'Status', 'Amount', 'Reason'], refunds.map((f) => [dateTime(f.processed_at || f.created_at), words(f.status), money(f.amount_minor), f.reason || '']), [2])
        : h('p', { class: 'a-orders__hint' }, 'No refunds.'),
    );

    timeline.update(events);
    const side = [];
    if (canManage) {
      if (actions) actions.update(order);
      else actions = createOrderActions({ order, onChanged: load });
      side.push(actions.el);
    } else {
      side.push(panel('Actions', h('p', { class: 'a-orders__hint' }, 'You can view orders but not change them.')));
    }
    side.push(timeline.el);

    body.replaceChildren(
      header,
      h('div', { class: 'a-orders__grid' }, [
        h('div', { class: 'a-orders__main' }, [itemsPanel, totalsPanel, paymentPanel, relatedPanel]),
        h('div', { class: 'a-orders__side' }, [...side, customerPanel, shipmentPanel]),
      ]),
    );
  }

  async function load() {
    status.textContent = 'Loading';
    try {
      const data = await adminOrderService.get(orderId);
      status.textContent = '';
      render(data);
      if (!viewedMarked && data.order && !data.order.first_viewed_at) {
        viewedMarked = true;
        adminOrderService.markViewed(orderId).catch(() => {});
      }
    } catch (error) {
      status.textContent = `${userMessage(error)} Go back to the list, or reload the page.`;
    }
  }

  await load();
}

main();

// END OF FILE
