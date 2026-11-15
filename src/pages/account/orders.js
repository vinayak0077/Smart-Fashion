/**
 * account/orders.js (PLAN_P6 027): the customer's order list with status labels, newest first, paged.
 * Loaded by src/pages/account.js. Exports render({ shell, session }).
 *  - Page number lives in the address (?page=2) so it can be shared and the Back button works.
 *  - Each row links to /account/orders/<id> (the detail section, item 028).
 *  - Fields are read defensively: a missing field is left out, never invented.
 */
import { h } from '../../core/dom.js';
import { formatMoney } from '../../core/money.js';
import { formatDate } from '../../core/format.js';
import { getQuery } from '../../core/router.js';
import { orderStatusLabel, orderStatusTone, paymentStatusLabel } from '../../core/status-labels.js';
import { orderService } from '../../services/order-service.js';

function pageFromAddress() {
  const n = Number.parseInt(getQuery().get('page') ?? '1', 10);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

function totalOf(order) {
  const minor = order?.totals?.total_minor ?? order?.total_minor;
  return Number.isInteger(minor) ? formatMoney(minor) : '';
}

function itemCountOf(order) {
  if (Array.isArray(order?.items)) return order.items.reduce((sum, i) => sum + (Number.isInteger(i?.quantity) ? i.quantity : 1), 0);
  return Number.isInteger(order?.item_count) ? order.item_count : null;
}

function orderRow(order) {
  const count = itemCountOf(order);
  const total = totalOf(order);
  const tone = orderStatusTone(order.order_status);
  return h('li', { class: 'c-account__order-card' }, [
    h('div', { class: 'c-account__order-main' }, [
      h('a', { class: 'c-account__order-link', href: `/account/orders/${encodeURIComponent(order.id)}` }, `Order ${order.order_number}`),
      h('p', { class: 'c-account__order-meta' }, [
        formatDate(order.placed_at, 'date'),
        count ? ` · ${count} ${count === 1 ? 'item' : 'items'}` : '',
        total ? ` · ${total}` : '',
      ]),
    ]),
    h('div', { class: 'c-account__order-status' }, [
      h('span', { class: `c-account__badge c-account__badge--${tone}` }, orderStatusLabel(order.order_status)),
      order.payment_status ? h('span', { class: 'c-account__order-pay' }, paymentStatusLabel(order.payment_status)) : null,
    ]),
  ]);
}

function pager(page, pageCount) {
  if (!(pageCount > 1)) return null;
  const link = (target, text, rel) =>
    h('a', { class: 'c-account__page-link', href: target === 1 ? '/account/orders' : `/account/orders?page=${target}`, rel }, text);
  return h('nav', { class: 'c-account__pager', 'aria-label': 'Order pages' }, [
    page > 1 ? link(page - 1, 'Previous', 'prev') : null,
    h('span', { class: 'c-account__page-now', 'aria-current': 'page' }, `Page ${page} of ${pageCount}`),
    page < pageCount ? link(page + 1, 'Next', 'next') : null,
  ]);
}

/** @param {{ shell: object }} ctx */
export async function render({ shell }) {
  shell.setTitle('Orders');
  shell.setLoading('Loading your orders');
  let result;
  try {
    result = await orderService.listMyOrders({ page: pageFromAddress() });
  } catch (error) {
    shell.showError(error, { onRetry: () => render({ shell }) });
    return;
  }
  const items = Array.isArray(result?.items) ? result.items : [];
  if (!items.length) {
    shell.show(
      h('p', { class: 'c-account__empty' }, [
        result?.page > 1 ? 'There are no orders on this page. ' : 'You have not placed an order yet. ',
        h('a', { href: result?.page > 1 ? '/account/orders' : '/shop' }, result?.page > 1 ? 'Back to your orders' : 'Start shopping'),
      ]),
    );
    return;
  }
  shell.show(
    h('p', { class: 'c-account__summary' }, `${result.total ?? items.length} ${(result.total ?? items.length) === 1 ? 'order' : 'orders'}`),
    h('ul', { class: 'c-account__order-cards' }, items.map(orderRow)),
    pager(result.page ?? 1, result.pageCount ?? 1),
  );
  shell.focusHeading();
}

// END OF FILE
