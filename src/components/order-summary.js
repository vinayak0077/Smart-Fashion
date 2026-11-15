/**
 * order-summary.js (PLAN_P4 014): the cart's summary box. It shows numbers from a quote_cart result and never adds
 * anything up itself: the total is quote.total_minor. Shipping and tax say "calculated at checkout" until a PIN code
 * is known. Only one coupon at a time. The summary keeps its inputs between updates so typing is never interrupted.
 */
import { h } from '../core/dom.js';
import { isPin } from '../core/validate.js';
import { blockerMessage, checkoutBlockers, couponStatus, shippingRow, taxRow } from '../pages/lib/cart-view-state.js';
import { createFormField } from './form-field.js';
import '../styles/components/basics.css';
import '../styles/components/order-summary.css';

const PENDING_TEXT = 'Calculated at checkout';

function row(label, value, { strong = false, kind } = {}) {
  return h('div', { class: ['c-summary__row', strong && 'c-summary__row--total'], dataset: kind ? { row: kind } : undefined }, [
    h('dt', {}, label),
    h('dd', {}, value),
  ]);
}

/**
 * @param {{ formatMoney: (minor: number) => string, checkoutHref: string, shopHref: string,
 *           onApplyCoupon: (code: string) => Promise<void>|void, onRemoveCoupon: () => Promise<void>|void,
 *           onCheckPin: (pin: string) => Promise<void>|void }} options
 * @returns {{ el: HTMLElement, update: (model: { quote: object|null, couponCode?: string, pincode?: string, couponMessage?: { type: 'error'|'success', text: string }|null, busy?: boolean }) => void }}
 */
export function createOrderSummary({ formatMoney, checkoutHref, shopHref, onApplyCoupon, onRemoveCoupon, onCheckPin }) {
  const rows = h('dl', { class: 'c-summary__rows' });

  // Coupon box
  const couponField = createFormField({ label: 'Discount code', name: 'coupon', maxlength: 40, autocomplete: 'off' });
  const couponButton = h('button', { class: 'c-button c-button--secondary', type: 'submit' }, 'Apply');
  const couponForm = h('form', { class: 'c-summary__form', novalidate: true }, [couponField.el, couponButton]);
  const couponApplied = h('div', { class: 'c-summary__applied', hidden: true });
  const couponMessage = h('p', { class: 'c-summary__message', hidden: true });

  // PIN check box
  const pinField = createFormField({
    label: 'Delivery PIN code',
    name: 'pincode',
    inputmode: 'numeric',
    maxlength: 6,
    autocomplete: 'postal-code',
    validate: (v) => (isPin(v) ? null : 'Enter a valid 6-digit PIN code.'),
  });
  const pinButton = h('button', { class: 'c-button c-button--secondary', type: 'submit' }, 'Check');
  const pinForm = h('form', { class: 'c-summary__form', novalidate: true }, [pinField.el, pinButton]);

  const pinMessage = h('p', { class: 'c-summary__message', hidden: true, role: 'status' });
  const checkoutArea = h('div', { class: 'c-summary__checkout' });
  const el = h('aside', { class: 'c-summary', 'aria-labelledby': 'cart-summary-title' }, [
    h('h2', { class: 'c-summary__title', id: 'cart-summary-title' }, 'Order summary'),
    rows,
    couponForm,
    couponApplied,
    couponMessage,
    pinForm,
    pinMessage,
    checkoutArea,
  ]);

  let busy = false;
  const setBusy = (next) => {
    busy = next;
    couponButton.disabled = next;
    pinButton.disabled = next;
  };

  couponForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const code = couponField.getValue().trim().toUpperCase();
    if (!code) {
      couponField.setError('Enter a discount code.');
      return;
    }
    couponField.setError(null);
    await onApplyCoupon(code);
  });
  pinForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !pinField.validate()) return;
    await onCheckPin(pinField.getValue().trim());
  });

  function drawCoupon(quote, couponCode, message) {
    const status = couponStatus(quote);
    const applied = status.state === 'applied';
    couponForm.hidden = applied;
    couponApplied.hidden = !applied;
    if (applied) {
      const remove = h('button', { class: 'c-summary__remove', type: 'button' }, 'Remove');
      remove.addEventListener('click', () => {
        if (!busy) onRemoveCoupon();
      });
      couponApplied.replaceChildren(h('span', {}, `Code ${status.code} applied`), remove);
    } else if (document.activeElement !== couponField.control) {
      couponField.setValue(couponCode ?? '');
    }
    const text = message ?? (status.state === 'rejected' ? { type: 'error', text: status.message } : null);
    couponMessage.hidden = !text;
    if (text) {
      couponMessage.textContent = text.text;
      couponMessage.dataset.type = text.type;
      couponMessage.setAttribute('role', text.type === 'error' ? 'alert' : 'status');
    }
  }

  function drawRows(quote, pincode) {
    const shipping = shippingRow(quote, pincode);
    const tax = taxRow(quote, pincode);
    let shippingValue = PENDING_TEXT;
    if (shipping.kind === 'free') shippingValue = 'Free';
    else if (shipping.kind === 'charge') shippingValue = formatMoney(shipping.amountMinor);
    else if (shipping.kind === 'unserviceable') shippingValue = shipping.message || 'We cannot deliver to this PIN code yet.';
    const days = shipping.minDays && shipping.maxDays ? ` (${shipping.minDays} to ${shipping.maxDays} days)` : '';

    if (!pincode) {
      pinMessage.hidden = true;
    } else if (shipping.kind === 'unserviceable') {
      pinMessage.hidden = false;
      pinMessage.dataset.type = 'error';
      pinMessage.textContent = shippingValue;
    } else if (shipping.kind === 'free' || shipping.kind === 'charge') {
      pinMessage.hidden = false;
      pinMessage.dataset.type = 'success';
      pinMessage.textContent = `Delivery is available to ${pincode}${days}.`;
    } else {
      pinMessage.hidden = true;
    }

    rows.replaceChildren(
      ...[row('Subtotal', formatMoney(quote.subtotal_minor), { kind: 'subtotal' }),
      quote.discount_total_minor > 0 ? row('Discount', `\u2212${formatMoney(quote.discount_total_minor)}`, { kind: 'discount' }) : null,
      row('Shipping', `${shippingValue}${shipping.kind === 'free' || shipping.kind === 'charge' ? days : ''}`, { kind: 'shipping' }),
      row('Tax', tax.kind === 'included' ? `Included: ${formatMoney(tax.amountMinor)}` : PENDING_TEXT, { kind: 'tax' }),
      row('Total', formatMoney(quote.total_minor), { strong: true, kind: 'total' }),
    ].filter(Boolean));
  }

  function drawCheckout(quote) {
    const { blocked, reasons } = checkoutBlockers(quote);
    const note = blocked ? blockerMessage(reasons) : '';
    checkoutArea.replaceChildren(
      ...[blocked
        ? h('button', { class: 'c-button c-button--primary c-summary__go', type: 'button', disabled: true }, 'Proceed to checkout')
        : h('a', { class: 'c-button c-button--primary c-summary__go', href: checkoutHref }, 'Proceed to checkout'),
      note ? h('p', { class: 'c-summary__message', 'data-type': 'error' }, note) : null,
      h('a', { class: 'c-summary__continue', href: shopHref }, 'Continue shopping'),
    ].filter(Boolean));
  }

  return {
    el,
    update({ quote, couponCode = '', pincode = '', couponMessage: message = null, busy: isBusy = false }) {
      setBusy(isBusy);
      if (!quote) return;
      if (document.activeElement !== pinField.control) pinField.setValue(pincode);
      drawRows(quote, pincode);
      drawCoupon(quote, couponCode, message);
      drawCheckout(quote);
    },
  };
}

// END OF FILE
