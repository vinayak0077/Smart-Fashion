/**
 * quantity-stepper.js (PLAN_P2 file 050): quantity control (minus, number field, plus). Styles live in basics.css (.c-stepper).
 * Limits: min 1 and max 100 by default (the cart limit, MAX_LINE_QUANTITY in cart-service.js). Pass a lower max
 * when the available stock is known. The server still checks stock again at every quote and order.
 * A typed value that is not a whole number in range is put back to the last good value when the field loses focus.
 */
import { h } from '../core/dom.js';
import { announce } from '../core/a11y.js';
import { icon } from './icons.js';
import { MAX_LINE_QUANTITY } from '../services/cart-service.js';
import '../styles/components/basics.css';

let counter = 0;

/**
 * @param {{ value?: number, min?: number, max?: number, label?: string, disabled?: boolean, onChange?: (value: number) => void }} [opts]
 * @returns {{ el: HTMLElement, getValue: () => number, setValue: (value: number) => void, setMax: (max: number) => void, setDisabled: (disabled: boolean) => void }}
 */
export function createQuantityStepper({ value = 1, min = 1, max = MAX_LINE_QUANTITY, label = 'Quantity', disabled = false, onChange } = {}) {
  counter += 1;
  const lower = Number.isInteger(min) && min >= 0 ? min : 1;
  let upper = Number.isInteger(max) && max >= lower ? max : MAX_LINE_QUANTITY;
  let current = Math.min(upper, Math.max(lower, Number.isInteger(value) ? value : lower));

  const input = h('input', {
    class: 'c-stepper__input',
    type: 'text',
    inputmode: 'numeric',
    pattern: '[0-9]*',
    autocomplete: 'off',
    id: `sf-qty-${counter}`,
    'aria-label': label,
    value: String(current),
  });
  const minus = h('button', { class: 'c-stepper__button', type: 'button', 'aria-label': `Decrease ${label.toLowerCase()}` }, [icon('minus')]);
  const plus = h('button', { class: 'c-stepper__button', type: 'button', 'aria-label': `Increase ${label.toLowerCase()}` }, [icon('plus')]);
  const el = h('div', { class: 'c-stepper', role: 'group', 'aria-label': label }, [minus, input, plus]);

  function refresh() {
    input.value = String(current);
    minus.disabled = disabled || current <= lower;
    plus.disabled = disabled || current >= upper;
    input.disabled = disabled;
  }

  function commit(next, { say = true } = {}) {
    const bounded = Math.min(upper, Math.max(lower, next));
    const changed = bounded !== current;
    current = bounded;
    refresh();
    if (changed) {
      if (say) announce(`${label} ${current}`);
      onChange?.(current);
    }
    if (next > upper) announce(`The most you can choose is ${upper}.`);
  }

  minus.addEventListener('click', () => commit(current - 1));
  plus.addEventListener('click', () => commit(current + 1));
  input.addEventListener('change', () => {
    const text = input.value.trim();
    if (/^\d+$/.test(text)) commit(Number(text));
    else refresh(); // not a whole number: put the last good value back
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      commit(current + 1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      commit(current - 1);
    }
  });

  refresh();
  return {
    el,
    getValue: () => current,
    setValue(next) {
      if (!Number.isInteger(next)) return;
      current = Math.min(upper, Math.max(lower, next));
      refresh();
    },
    setMax(nextMax) {
      if (!Number.isInteger(nextMax) || nextMax < lower) return;
      upper = nextMax;
      if (current > upper) commit(upper);
      else refresh();
    },
    setDisabled(next) {
      disabled = Boolean(next);
      refresh();
    },
  };
}

// END OF FILE
