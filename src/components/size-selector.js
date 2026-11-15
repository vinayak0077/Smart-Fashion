/**
 * size-selector.js (PLAN_P2 file 049, part 1): size choice as real radio buttons. Styles live in basics.css (.c-selector).
 * Unavailable sizes stay visible but disabled (PART 5.2). Nothing is selected until the person chooses (no silent default).
 * Radio buttons give arrow-key movement and the correct screen reader announcements for free.
 */
import { h } from '../core/dom.js';
import '../styles/components/basics.css';

let counter = 0;

/**
 * @param {Array<{ value: string, label?: string, available?: boolean }>} sizes
 * @param {{ name?: string, legend?: string, value?: string|null, required?: boolean, onChange?: (value: string) => void, hint?: string }} [opts]
 * @returns {{ el: HTMLFieldSetElement, getValue: () => string|null, setValue: (value: string|null) => void, setOptions: (sizes: Array<object>) => void, setError: (message: string|null) => void }}
 */
export function createSizeSelector(sizes = [], { name, legend = 'Size', value = null, required = true, onChange, hint } = {}) {
  counter += 1;
  const group = name ?? `sf-size-${counter}`;
  const hintId = `${group}-hint`;
  let selected = value;

  const options = h('div', { class: 'c-selector__options' });
  const message = h('p', { class: 'c-selector__hint', id: hintId, role: 'status' }, hint ?? '');
  message.hidden = !hint;
  const el = h('fieldset', { class: 'c-selector c-selector--size', 'aria-describedby': hintId }, [
    h('legend', { class: 'c-selector__legend' }, [legend, required ? h('span', { class: 'c-field__required', 'aria-hidden': 'true' }, ' *') : null]),
    options,
    message,
  ]);

  function renderOptions(list) {
    options.replaceChildren();
    for (const size of Array.isArray(list) ? list : []) {
      if (typeof size?.value !== 'string' || !size.value) continue;
      const available = size.available !== false;
      const input = h('input', {
        class: 'c-selector__input',
        type: 'radio',
        name: group,
        value: size.value,
        disabled: !available,
        checked: available && size.value === selected,
        required: required || undefined,
        'aria-label': available ? undefined : `${size.label ?? size.value}, unavailable`,
      });
      input.addEventListener('change', () => {
        selected = size.value;
        setError(null);
        onChange?.(size.value);
      });
      options.append(
        h('label', { class: 'c-selector__option' }, [input, h('span', { class: 'c-selector__face' }, size.label ?? size.value)]),
      );
    }
    if (selected && !options.querySelector('input:checked')) selected = null;
  }

  function setError(messageText) {
    message.textContent = messageText ?? hint ?? '';
    message.hidden = !(messageText || hint);
    message.classList.toggle('c-field__error', Boolean(messageText));
    el.toggleAttribute('data-invalid', Boolean(messageText));
  }

  renderOptions(sizes);
  return {
    el,
    getValue: () => selected,
    setValue(next) {
      selected = next;
      for (const input of options.querySelectorAll('input')) input.checked = !input.disabled && input.value === next;
      if (next && !options.querySelector('input:checked')) selected = null;
    },
    setOptions(list) {
      renderOptions(list);
    },
    setError,
  };
}

// END OF FILE
