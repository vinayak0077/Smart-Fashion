/**
 * shipping-options.js (PLAN_P5 010): the delivery choice, shown from the SERVER quote only (quote.shipping).
 * quote_cart returns ONE shipping method per PIN (method, charge, estimated days). This component never invents an option,
 * a charge or a delivery date: with no PIN or an unserviceable PIN it says so, and checkout stays blocked.
 * Styles: ../styles/components/shipping-options.css
 */
import { h } from '../core/dom.js';
import '../styles/components/shipping-options.css';

const REASON_TEXT = Object.freeze({
  pincode_required: 'Enter your PIN code to see delivery options.',
  invalid_pincode: 'That PIN code does not look right. Check it and try again.',
  not_serviceable: 'We do not deliver to this PIN code yet.',
  not_configured: 'Delivery is not set up for this area yet. Please try again later.',
  cod_not_available: 'Cash on Delivery is not available for this PIN code. Choose Pay online instead.',
});

/** Friendly text for quote.shipping.reason (null when the reason is unknown or missing). */
export function shippingReasonText(reason) {
  return REASON_TEXT[reason] ?? null;
}

/** "Delivery in 3 to 5 days", "Delivery in 2 days", or '' when the quote has no estimate. */
export function deliveryEstimateText(shipping) {
  const min = Number(shipping?.estimated_min_days);
  const max = Number(shipping?.estimated_max_days);
  if (!Number.isInteger(min) || !Number.isInteger(max) || max < 1 || min < 0 || max < min) return '';
  if (min === max) return `Delivery in ${max} day${max === 1 ? '' : 's'}`;
  return `Delivery in ${min} to ${max} days`;
}

/** The delivery method name for people: "standard" -> "Standard delivery". */
export function methodLabel(method) {
  const text = String(method ?? '').trim();
  if (!text) return 'Delivery';
  const pretty = text.replaceAll('_', ' ');
  return `${pretty.charAt(0).toUpperCase()}${pretty.slice(1)} delivery`;
}

/**
 * @param {{ formatMoney: (minor: number) => string }} options
 * @returns {{ el: HTMLElement, update: (quote: object|null, pincode: string) => void, getMethod: () => string|null }}
 */
export function createShippingOptions({ formatMoney }) {
  const body = h('div', { class: 'c-shipping__body' });
  const el = h('section', { class: 'c-shipping', 'aria-labelledby': 'sf-shipping-title' }, [
    h('h2', { class: 'c-shipping__title', id: 'sf-shipping-title' }, 'Delivery'),
    body,
  ]);
  let method = null;

  function message(text, tone = 'info') {
    body.replaceChildren(h('p', { class: 'c-shipping__note', 'data-tone': tone, role: 'status' }, text));
  }

  return {
    el,
    getMethod: () => method,
    update(quote, pincode) {
      const shipping = quote?.shipping;
      method = null;
      if (!pincode) {
        message(REASON_TEXT.pincode_required);
        return;
      }
      if (!shipping) {
        message('Checking delivery for your PIN code...');
        return;
      }
      if (!shipping.serviceable) {
        // cod_not_available is about the payment choice, not the delivery: the payment box explains it too.
        message(shippingReasonText(shipping.reason) ?? 'We cannot deliver with this choice right now.', 'error');
        return;
      }
      method = shipping.method;
      const charge = Number(shipping.charge_minor);
      const price = charge === 0 ? 'Free' : formatMoney(charge);
      const estimate = deliveryEstimateText(shipping);
      body.replaceChildren(
        h('div', { class: 'c-shipping__option' }, [
          h('span', { class: 'c-shipping__mark', 'aria-hidden': 'true' }),
          h('div', { class: 'c-shipping__text' }, [h('strong', {}, methodLabel(shipping.method)), estimate ? h('span', { class: 'c-shipping__estimate' }, estimate) : null]),
          h('span', { class: 'c-shipping__price' }, price),
        ]),
      );
    },
  };
}

// END OF FILE
