/**
 * order-details.js (PLAN_P5 018): one order shown read-only: number, status, progress, items, totals, address, tracking.
 * Shared by the confirmation page, the guest order view (track-order) and, in Phase 6, the account order page.
 * EVERY amount is read from the order the server returned (totals.*, items[].unit_price_minor). Nothing is added up here.
 * Prints cleanly: on paper the page is titled "Order summary" until an invoice number exists, then "Invoice <number>" (PLAN_P5 decision b).
 * Styles: ../styles/components/order-details.css
 */
import { h } from '../core/dom.js';
import { canPayAgain, formatOrderDate, orderStatusText, paymentText, printTitle, progressSteps, trackingLink } from '../pages/lib/order-view.js';
import '../styles/components/order-details.css';

let counter = 0;

function addressLines(a) {
  return [a.full_name, a.line1, a.line2, a.landmark, [a.city, a.state].filter(Boolean).join(', ') + (a.pincode ? ` ${a.pincode}` : ''), a.phone ? `Phone: ${a.phone}` : ''].filter((line) => line && String(line).trim());
}

/**
 * @param {{ formatMoney: (minor: number) => string, showPrint?: boolean }} options
 * @returns {{ el: HTMLElement, update: (order: object) => void }}
 */
export function createOrderDetails({ formatMoney, showPrint = true }) {
  counter += 1;
  const titleId = `sf-order-details-${counter}`;
  const el = h('article', { class: 'c-order-details', 'aria-labelledby': titleId });

  function row(label, value, { strong = false } = {}) {
    return [h('dt', { class: ['c-order-details__label', strong && 'is-strong'] }, label), h('dd', { class: ['c-order-details__value', strong && 'is-strong'] }, value)];
  }

  function update(order) {
    const totals = order.totals ?? {};
    const steps = progressSteps(order);
    const tracking = order.tracking;
    const link = trackingLink(order);

    const head = h('header', { class: 'c-order-details__head' }, [
      h('p', { class: 'c-order-details__print-title' }, printTitle(order)),
      h('h2', { class: 'c-order-details__title', id: titleId }, `Order ${order.order_number}`),
      h('p', { class: 'c-order-details__meta' }, [order.placed_at ? `Placed on ${formatOrderDate(order.placed_at)}` : null]),
      h('p', { class: 'c-order-details__status' }, [h('strong', {}, orderStatusText(order.order_status)), ' \u00b7 ', paymentText(order)]),
      showPrint ? h('button', { type: 'button', class: 'c-button c-button--secondary c-order-details__print', onClick: () => window.print() }, 'Print') : null,
    ]);

    const progress =
      steps.length > 1
        ? h(
            'ol',
            { class: 'c-order-details__steps', 'aria-label': 'Order progress' },
            steps.map((s) =>
              h('li', { class: ['c-order-details__step', s.done && 'is-done'] }, [
                h('span', { class: 'c-order-details__step-label' }, s.label),
                s.done && s.at ? h('span', { class: 'c-order-details__step-date' }, formatOrderDate(s.at)) : null,
                h('span', { class: 'c-sr-only' }, s.done ? ' (done)' : ' (not yet)'),
              ]),
            ),
          )
        : null;

    const items = h(
      'ul',
      { class: 'c-order-details__items' },
      (order.items ?? []).map((item) =>
        h('li', { class: 'c-order-details__item' }, [
          item.image_url ? h('img', { class: 'c-order-details__thumb', src: item.image_url, alt: '', width: 64, height: 80, loading: 'lazy' }) : h('span', { class: 'c-order-details__thumb c-order-details__thumb--empty', 'aria-hidden': 'true' }),
          h('div', { class: 'c-order-details__item-text' }, [
            h('span', { class: 'c-order-details__item-name' }, item.name),
            [item.color, item.size].filter(Boolean).length ? h('span', { class: 'c-order-details__item-meta' }, [item.color, item.size].filter(Boolean).join(' / ')) : null,
            h('span', { class: 'c-order-details__item-meta' }, `Qty ${item.quantity}`),
          ]),
          h('span', { class: 'c-order-details__item-price' }, `${formatMoney(item.unit_price_minor)} each`),
        ]),
      ),
    );

    const shippingCharge = Number(totals.shipping?.charge_minor);
    const rows = [...row('Subtotal', formatMoney(totals.subtotal_minor))];
    if (totals.discount_total_minor > 0) rows.push(...row(order.coupon_code ? `Discount (${order.coupon_code})` : 'Discount', `-${formatMoney(totals.discount_total_minor)}`));
    rows.push(...row('Delivery', shippingCharge === 0 ? 'Free' : formatMoney(shippingCharge)));
    if (totals.cod_charge_minor > 0) rows.push(...row('Cash on Delivery charge', formatMoney(totals.cod_charge_minor)));
    rows.push(...row('Total', formatMoney(totals.total_minor), { strong: true }));
    const taxNote = totals.tax?.total_minor > 0 ? h('p', { class: 'c-order-details__tax' }, `Includes ${formatMoney(totals.tax.total_minor)} in taxes`) : null;

    const address = order.address ? addressLines(order.address) : [];
    const addressBlock = address.length
      ? h('section', { class: 'c-order-details__block', 'aria-label': 'Delivery address' }, [h('h3', { class: 'c-order-details__subtitle' }, 'Delivery address'), h('p', { class: 'c-order-details__address' }, address.flatMap((line, i) => (i === 0 ? [line] : [h('br'), line])))])
      : null;

    const trackingBlock = tracking
      ? h('section', { class: 'c-order-details__block', 'aria-label': 'Tracking' }, [
          h('h3', { class: 'c-order-details__subtitle' }, 'Tracking'),
          h('p', {}, [`${tracking.carrier}: ${tracking.number}`, link ? [' ', h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Track shipment')] : null]),
        ])
      : null;

    const payNote = canPayAgain(order) ? h('p', { class: 'c-order-details__note' }, 'This order is waiting for payment.') : null;

    // Empty blocks are null; replaceChildren would print them as the text "null", so they are left out.
    el.replaceChildren(
      ...[
        head,
        progress,
        payNote,
        h('section', { class: 'c-order-details__block', 'aria-label': 'Items' }, [h('h3', { class: 'c-order-details__subtitle' }, 'Items'), items]),
        h('section', { class: 'c-order-details__block', 'aria-label': 'Totals' }, [h('dl', { class: 'c-order-details__rows' }, rows), taxNote]),
        addressBlock,
        trackingBlock,
      ].filter(Boolean),
    );
  }

  return { el, update };
}

// END OF FILE
