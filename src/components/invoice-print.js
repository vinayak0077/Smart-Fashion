// @path: src/components/invoice-print.js
/**
 * invoice-print.js (PLAN_P6 040): printable invoice for one order of the signed-in customer.
 *   createInvoice({ order, formatMoney, onBack? }) -> { el }
 * Shown inside the account order page (pages/account/order.js) in place of the order details.
 * EVERY amount is read from the order the server returned (totals.*, items[].unit_price_minor). Nothing is added up here.
 * The invoice number is assigned by the server when the order ships (PLAN_P5 decision b): without one this is an
 * "Order summary" (printTitle), never an invoice. The page prints on its own; the buttons are hidden on paper.
 * All text is set as text, never as HTML.
 * Styles: ../styles/components/invoice-print.css
 */
import { h } from '../core/dom.js';
import { formatOrderDate, paymentText, printTitle } from '../pages/lib/order-view.js';
import '../styles/components/invoice-print.css';

function addressLines(a) {
  return [a.full_name, a.line1, a.line2, a.landmark, [a.city, a.state].filter(Boolean).join(', ') + (a.pincode ? ` ${a.pincode}` : ''), a.phone ? `Phone: ${a.phone}` : ''].filter((line) => line && String(line).trim());
}

function totalsRows(order, formatMoney) {
  const totals = order.totals ?? {};
  const shippingCharge = Number(totals.shipping?.charge_minor);
  const rows = [['Subtotal', formatMoney(totals.subtotal_minor), false]];
  if (totals.discount_total_minor > 0) rows.push([order.coupon_code ? `Discount (${order.coupon_code})` : 'Discount', `-${formatMoney(totals.discount_total_minor)}`, false]);
  rows.push(['Delivery', shippingCharge === 0 ? 'Free' : formatMoney(shippingCharge), false]);
  if (totals.cod_charge_minor > 0) rows.push(['Cash on Delivery charge', formatMoney(totals.cod_charge_minor), false]);
  rows.push(['Total', formatMoney(totals.total_minor), true]);
  return rows;
}

/**
 * @param {{ order: object, formatMoney: (minor: number) => string, onBack?: () => void }} options
 * @returns {{ el: HTMLElement }}
 */
export function createInvoice({ order, formatMoney, onBack }) {
  const totals = order.totals ?? {};
  const title = printTitle(order);

  const toolbar = h('div', { class: 'c-invoice__toolbar' }, [
    typeof onBack === 'function' ? h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: () => onBack() }, 'Back to order') : null,
    h('button', { type: 'button', class: 'c-button c-button--primary', onClick: () => window.print() }, 'Print'),
  ].filter(Boolean));

  const head = h('header', { class: 'c-invoice__head' }, [
    h('p', { class: 'c-invoice__brand' }, 'Smart Fashion'),
    h('h2', { class: 'c-invoice__title' }, title),
    h('dl', { class: 'c-invoice__meta' }, [
      h('dt', {}, 'Order number'),
      h('dd', {}, order.order_number),
      order.placed_at ? h('dt', {}, 'Order date') : null,
      order.placed_at ? h('dd', {}, formatOrderDate(order.placed_at)) : null,
      h('dt', {}, 'Payment'),
      h('dd', {}, paymentText(order)),
    ].filter(Boolean)),
  ]);

  const lines = order.address ? addressLines(order.address) : [];
  const address = lines.length
    ? h('section', { class: 'c-invoice__block', 'aria-label': 'Delivery address' }, [
        h('h3', { class: 'c-invoice__subtitle' }, 'Delivered to'),
        h('p', { class: 'c-invoice__address' }, lines.flatMap((line, i) => (i === 0 ? [line] : [h('br'), line]))),
      ])
    : null;

  const table = h('table', { class: 'c-invoice__table' }, [
    h('thead', {}, [h('tr', {}, [h('th', { scope: 'col' }, 'Item'), h('th', { scope: 'col', class: 'is-num' }, 'Qty'), h('th', { scope: 'col', class: 'is-num' }, 'Price each')])]),
    h(
      'tbody',
      {},
      (order.items ?? []).map((item) =>
        h('tr', {}, [
          h('td', {}, [h('span', { class: 'c-invoice__item-name' }, item.name), [item.color, item.size].filter(Boolean).length ? h('span', { class: 'c-invoice__item-meta' }, [item.color, item.size].filter(Boolean).join(' / ')) : null]),
          h('td', { class: 'is-num' }, String(item.quantity)),
          h('td', { class: 'is-num' }, formatMoney(item.unit_price_minor)),
        ]),
      ),
    ),
  ]);

  const rows = totalsRows(order, formatMoney).flatMap(([label, value, strong]) => [h('dt', { class: strong ? 'is-strong' : '' }, label), h('dd', { class: strong ? 'is-strong' : '' }, value)]);
  const taxNote = totals.tax?.total_minor > 0 ? h('p', { class: 'c-invoice__note' }, `Includes ${formatMoney(totals.tax.total_minor)} in taxes`) : null;

  const el = h('article', { class: 'c-invoice', 'aria-label': title }, [
    toolbar,
    head,
    address,
    h('section', { class: 'c-invoice__block', 'aria-label': 'Items' }, [table]),
    h('section', { class: 'c-invoice__block', 'aria-label': 'Totals' }, [h('dl', { class: 'c-invoice__totals' }, rows), taxNote]),
    h('p', { class: 'c-invoice__note' }, 'This is a computer-generated document.'),
  ].filter(Boolean));

  return { el };
}

// END OF FILE
