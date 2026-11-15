/**
 * checkout-summary.js (PLAN_P5 012): the order summary beside (desktop) or above (mobile) the checkout form.
 * EVERY number comes from the server quote (quote_cart): lines, subtotal, discount, shipping, COD charge, total. Nothing is added up here.
 *  - On small screens the lines fold away, but the total always stays visible (PART 5.8 additions).
 *  - Has the coupon box and the reservation countdown line.
 * Styles: ../styles/components/checkout-summary.css
 */
import { h } from '../core/dom.js';
import { couponMessage } from '../pages/lib/cart-view-state.js';
import '../styles/components/checkout-summary.css';

let counter = 0;

/**
 * @param {{ formatMoney: (minor: number) => string, onApplyCoupon: (code: string) => Promise<void>|void, onRemoveCoupon: () => Promise<void>|void }} options
 * @returns {{ el: HTMLElement,
 *   update: (state: { quote: object, display?: Map<string,{image_url?: string|null}>|Record<string,any>, couponCode?: string, pincode?: string }) => void,
 *   setCountdown: (text: string, tone?: 'info'|'warning'|'error') => void,
 *   setBusy: (busy: boolean) => void }}
 */
export function createCheckoutSummary({ formatMoney, onApplyCoupon, onRemoveCoupon }) {
  counter += 1;
  const bodyId = `sf-checkout-summary-${counter}`;
  let open = false;
  let busy = false;
  let appliedCode = '';

  const totalText = h('span', { class: 'c-checkout-summary__total-now' }, '');
  const toggle = h(
    'button',
    {
      type: 'button',
      class: 'c-checkout-summary__toggle',
      'aria-expanded': 'false',
      'aria-controls': bodyId,
      onClick: () => {
        open = !open;
        sync();
      },
    },
    [h('span', {}, 'Order summary'), totalText],
  );

  const countdown = h('p', { class: 'c-checkout-summary__countdown', role: 'timer' });
  countdown.hidden = true;
  const lines = h('ul', { class: 'c-checkout-summary__lines' });

  const couponInput = h('input', { class: 'c-checkout-summary__coupon-input', type: 'text', name: 'coupon', id: `${bodyId}-coupon`, autocomplete: 'off', maxlength: 40, autocapitalize: 'characters', spellcheck: 'false' });
  const couponMessageEl = h('p', { class: 'c-checkout-summary__coupon-message', role: 'status' });
  couponMessageEl.hidden = true;
  const couponButton = h('button', { type: 'submit', class: 'c-checkout-summary__coupon-button' }, 'Apply');
  const couponForm = h(
    'form',
    {
      class: 'c-checkout-summary__coupon',
      novalidate: true,
      onSubmit: async (event) => {
        event.preventDefault();
        if (busy) return;
        if (appliedCode) {
          await onRemoveCoupon();
          return;
        }
        const code = couponInput.value.trim();
        if (!code) {
          showCouponMessage('Enter a coupon code.', 'error');
          return;
        }
        await onApplyCoupon(code);
      },
    },
    [h('label', { class: 'c-checkout-summary__coupon-label', for: `${bodyId}-coupon` }, 'Coupon code'), h('div', { class: 'c-checkout-summary__coupon-row' }, [couponInput, couponButton]), couponMessageEl],
  );

  const rows = h('dl', { class: 'c-checkout-summary__rows' });
  const taxNote = h('p', { class: 'c-checkout-summary__tax' });
  taxNote.hidden = true;
  const body = h('div', { class: 'c-checkout-summary__body', id: bodyId }, [lines, couponForm, rows, taxNote]);
  const el = h('aside', { class: 'c-checkout-summary', 'aria-label': 'Order summary', 'data-open': 'false' }, [toggle, countdown, body]);

  function sync() {
    el.dataset.open = open ? 'true' : 'false';
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function showCouponMessage(text, tone) {
    couponMessageEl.textContent = text || '';
    couponMessageEl.hidden = !text;
    couponMessageEl.dataset.tone = tone || 'info';
  }

  function row(label, value, { strong = false, tone = '' } = {}) {
    return [h('dt', { class: ['c-checkout-summary__label', strong && 'is-strong'] }, label), h('dd', { class: ['c-checkout-summary__value', strong && 'is-strong'], 'data-tone': tone || undefined }, value)];
  }

  function emptyThumb() {
    return h('span', { class: 'c-checkout-summary__thumb c-checkout-summary__thumb--empty', 'aria-hidden': 'true' });
  }

  // A picture that cannot load is swapped for the empty placeholder (hides the symptom; the cause is the image address).
  function thumbFor(src) {
    const img = h('img', { class: 'c-checkout-summary__thumb', src, alt: '', width: 64, height: 80, loading: 'lazy' });
    img.addEventListener('error', () => img.replaceWith(emptyThumb()), { once: true });
    return img;
  }

  function displayFor(display, id) {
    if (!display) return null;
    return (display instanceof Map ? display.get(id) : display[id]) ?? null;
  }

  return {
    el,
    update({ quote, display, couponCode = '', pincode = '' }) {
      totalText.textContent = formatMoney(quote.total_minor);

      lines.replaceChildren(
        ...quote.lines.map((line) => {
          const picture = displayFor(display, line.variant_id)?.image_url;
          const unavailable = Array.isArray(line.issues) && line.issues.includes('unavailable');
          const details = [line.color, line.size].filter(Boolean).join(' / ');
          return h('li', { class: ['c-checkout-summary__line', unavailable && 'is-unavailable'] }, [
            picture ? thumbFor(picture) : emptyThumb(),
            h('div', { class: 'c-checkout-summary__line-text' }, [
              h('span', { class: 'c-checkout-summary__line-name' }, unavailable ? 'This item is no longer available' : line.product_name),
              details ? h('span', { class: 'c-checkout-summary__line-meta' }, details) : null,
              h('span', { class: 'c-checkout-summary__line-meta' }, `Qty ${line.quantity}`),
              Array.isArray(line.issues) && line.issues.length > 0 && !unavailable ? h('span', { class: 'c-checkout-summary__line-issue' }, 'Check this item in your cart') : null,
            ]),
            unavailable ? null : h('span', { class: 'c-checkout-summary__line-price' }, formatMoney(line.line_subtotal_minor)),
          ]);
        }),
      );

      // Coupon box state comes from the server's answer.
      appliedCode = quote.coupon?.valid ? quote.coupon.code : '';
      couponInput.value = appliedCode || couponCode || '';
      couponInput.readOnly = Boolean(appliedCode);
      couponButton.textContent = appliedCode ? 'Remove' : 'Apply';
      if (appliedCode) showCouponMessage(`Coupon ${appliedCode} applied.`, 'success');
      else if (quote.coupon && quote.coupon.valid === false) showCouponMessage(couponMessage(quote.coupon.error_code), 'error');
      else showCouponMessage('', 'info');

      const shipping = quote.shipping;
      const shippingValue = !pincode ? 'Enter PIN code' : shipping?.serviceable ? (Number(shipping.charge_minor) === 0 ? 'Free' : formatMoney(shipping.charge_minor)) : 'Not available';
      const children = [...row('Subtotal', formatMoney(quote.subtotal_minor))];
      if (quote.discount_total_minor > 0) children.push(...row('Discount', `-${formatMoney(quote.discount_total_minor)}`, { tone: 'success' }));
      children.push(...row('Delivery', shippingValue));
      if (quote.cod_charge_minor > 0) children.push(...row('Cash on Delivery charge', formatMoney(quote.cod_charge_minor)));
      children.push(...row('Total', formatMoney(quote.total_minor), { strong: true }));
      rows.replaceChildren(...children);
      const showTax = Boolean(quote.tax && Number.isSafeInteger(quote.tax.total_minor) && quote.tax.total_minor > 0 && pincode);
      taxNote.textContent = showTax ? `Includes ${formatMoney(quote.tax.total_minor)} in taxes` : '';
      taxNote.hidden = !showTax;
    },
    setCountdown(text, tone = 'info') {
      countdown.textContent = text || '';
      countdown.hidden = !text;
      countdown.dataset.tone = tone;
    },
    setBusy(next) {
      busy = Boolean(next);
      couponButton.disabled = busy;
      couponInput.disabled = busy && !appliedCode;
    },
  };
}

// END OF FILE
