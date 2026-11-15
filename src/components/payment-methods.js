/**
 * payment-methods.js (PLAN_P5 011): "Pay online" and "Cash on Delivery" (D08).
 *  - Online is always offered. COD is offered only when the page says it is available (the server's `cod_available`).
 *  - The COD charge shown is the number the server put in the quote (`cod_charge_minor`); nothing is added up here.
 *  - COD needs an explicit confirm step (checkbox) before "Place order" can be enabled (PART 5.8 additions).
 *  - No card fields: online payment opens Razorpay's own window, so card data never touches this site.
 * Styles: ../styles/components/payment-methods.css
 */
import { h } from '../core/dom.js';
import '../styles/components/payment-methods.css';

let counter = 0;

/**
 * @param {{ formatMoney: (minor: number) => string,
 *           onChange?: (state: { method: ''|'online'|'cod', codConfirmed: boolean }) => void }} options
 * @returns {{ el: HTMLElement,
 *             update: (options: Array<{ id: 'online'|'cod', available: boolean, note: string }>, codChargeMinor: number|null) => void,
 *             getMethod: () => ''|'online'|'cod', isCodConfirmed: () => boolean, setMethod: (m: ''|'online'|'cod') => void,
 *             setDisabled: (d: boolean) => void }}
 */
export function createPaymentMethods({ formatMoney, onChange }) {
  counter += 1;
  const name = `sf-payment-${counter}`;
  let method = '';
  let codConfirmed = false;
  let optionsState = [];
  let codCharge = null;

  const list = h('div', { class: 'c-payment__list' });
  const codConfirmBox = h('input', {
    type: 'checkbox',
    id: `${name}-cod-confirm`,
    class: 'c-payment__check',
    onChange: (event) => {
      codConfirmed = event.target.checked;
      emit();
    },
  });
  const codConfirm = h('div', { class: 'c-payment__cod-confirm' }, [
    codConfirmBox,
    h('label', { for: `${name}-cod-confirm` }, 'I confirm this Cash on Delivery order and will pay when it arrives.'),
  ]);
  codConfirm.hidden = true;

  const el = h('fieldset', { class: 'c-payment' }, [h('legend', { class: 'c-payment__legend' }, 'Payment'), list, codConfirm]);

  function emit() {
    onChange?.({ method, codConfirmed: method === 'cod' && codConfirmed });
  }

  function choose(next) {
    if (method === next) return;
    method = next;
    if (next !== 'cod') codConfirmed = false;
    codConfirmBox.checked = codConfirmed;
    render();
    emit();
  }

  function render() {
    const codOption = optionsState.find((o) => o.id === 'cod');
    // A choice that is no longer possible (PIN changed) is dropped, never kept silently.
    if (method === 'cod' && !codOption?.available) {
      method = '';
      codConfirmed = false;
      codConfirmBox.checked = false;
      queueMicrotask(emit);
    }
    list.replaceChildren(
      ...optionsState.map((option) => {
        const id = `${name}-${option.id}`;
        const isCod = option.id === 'cod';
        const title = isCod ? 'Cash on Delivery' : 'Pay online';
        const extra = isCod && option.available && Number.isSafeInteger(codCharge) && codCharge > 0 ? `Extra charge ${formatMoney(codCharge)}` : null;
        return h('div', { class: ['c-payment__option', !option.available && 'is-unavailable'] }, [
          h('input', { type: 'radio', name, id, value: option.id, checked: method === option.id, disabled: !option.available, onChange: () => choose(option.id) }),
          h('label', { for: id }, [
            h('strong', {}, title),
            h('span', { class: 'c-payment__note' }, option.note),
            extra ? h('span', { class: 'c-payment__charge' }, extra) : null,
          ]),
        ]);
      }),
    );
    codConfirm.hidden = method !== 'cod';
  }

  return {
    el,
    getMethod: () => method,
    isCodConfirmed: () => method === 'cod' && codConfirmed,
    setMethod(next) {
      if (next === '' || next === 'online' || next === 'cod') choose(next);
    },
    update(options, codChargeMinor) {
      optionsState = Array.isArray(options) ? options : [];
      codCharge = Number.isSafeInteger(codChargeMinor) ? codChargeMinor : null;
      render();
    },
    setDisabled(disabled) {
      el.disabled = Boolean(disabled);
    },
  };
}

// END OF FILE
