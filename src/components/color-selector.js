/**
 * color-selector.js (PLAN_P2 file 049, part 2): colour choice as real radio buttons with a swatch. Styles live in basics.css.
 * The colour NAME is always the accessible label (never colour alone). The swatch colour is passed through the CSS
 * custom property --swatch, so no colour value is ever written into an inline style attribute.
 * Product colours come from the product data (variants.color and an optional hex/rgb swatch).
 */
import { h } from '../core/dom.js';
import '../styles/components/basics.css';

let counter = 0;
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([0-9\s.,%/]+\))$/i;

/**
 * @param {Array<{ value: string, label?: string, swatch?: string|null, available?: boolean }>} colors
 * @param {{ name?: string, legend?: string, value?: string|null, required?: boolean, onChange?: (value: string) => void }} [opts]
 * @returns {{ el: HTMLFieldSetElement, getValue: () => string|null, setValue: (value: string|null) => void, setOptions: (colors: Array<object>) => void, setError: (message: string|null) => void }}
 */
export function createColorSelector(colors = [], { name, legend = 'Colour', value = null, required = true, onChange } = {}) {
  counter += 1;
  const group = name ?? `sf-color-${counter}`;
  const statusId = `${group}-status`;
  let selected = value;

  const options = h('div', { class: 'c-selector__options' });
  const status = h('p', { class: 'c-selector__hint', id: statusId, role: 'status' });
  const legendEl = h('legend', { class: 'c-selector__legend' }, [legend, required ? h('span', { class: 'c-field__required', 'aria-hidden': 'true' }, ' *') : null]);
  const chosen = h('span', { class: 'c-selector__chosen' });
  legendEl.append(chosen);
  const el = h('fieldset', { class: 'c-selector c-selector--color', 'aria-describedby': statusId }, [legendEl, options, status]);
  status.hidden = true;

  function showChosen() {
    chosen.textContent = selected ? `: ${selected}` : '';
  }

  function renderOptions(list) {
    options.replaceChildren();
    for (const color of Array.isArray(list) ? list : []) {
      if (typeof color?.value !== 'string' || !color.value) continue;
      const label = color.label ?? color.value;
      const available = color.available !== false;
      const input = h('input', {
        class: 'c-selector__input',
        type: 'radio',
        name: group,
        value: color.value,
        disabled: !available,
        checked: available && color.value === selected,
        required: required || undefined,
        'aria-label': available ? label : `${label}, unavailable`,
      });
      const swatchValid = typeof color.swatch === 'string' && SAFE_COLOR.test(color.swatch.trim());
      // no valid swatch: the face shows the colour name as text so the choice is still usable
      const face = h(
        'span',
        { class: swatchValid ? 'c-selector__face c-selector__swatch' : 'c-selector__face', style: swatchValid ? { '--swatch': color.swatch.trim() } : undefined },
        swatchValid ? [] : label,
      );
      input.addEventListener('change', () => {
        selected = color.value;
        setError(null);
        showChosen();
        onChange?.(color.value);
      });
      options.append(h('label', { class: 'c-selector__option', title: label }, [input, face]));
    }
    if (selected && !options.querySelector('input:checked')) selected = null;
    showChosen();
  }

  function setError(messageText) {
    status.textContent = messageText ?? '';
    status.hidden = !messageText;
    status.classList.toggle('c-field__error', Boolean(messageText));
    el.toggleAttribute('data-invalid', Boolean(messageText));
  }

  renderOptions(colors);
  return {
    el,
    getValue: () => selected,
    setValue(next) {
      selected = next;
      for (const input of options.querySelectorAll('input')) input.checked = !input.disabled && input.value === next;
      if (next && !options.querySelector('input:checked')) selected = null;
      showChosen();
    },
    setOptions(list) {
      renderOptions(list);
    },
    setError,
  };
}

// END OF FILE
