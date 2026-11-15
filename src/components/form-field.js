/**
 * form-field.js (PLAN_P2 file 053): a labelled form field with hint and validation message. Styles live in basics.css (.c-field).
 * Rules from PART 3.9: every control has a visible <label>; errors are linked with aria-describedby and announced;
 * required fields are marked; autocomplete is set by the caller. Works for input, textarea and select.
 * Validation is client-side help only: the server validates everything again.
 */
import { h } from '../core/dom.js';
import '../styles/components/basics.css';

let counter = 0;

/**
 * @param {{ label: string, name: string, type?: string, as?: 'input'|'textarea'|'select', value?: string, required?: boolean,
 *           hint?: string, autocomplete?: string, inputmode?: string, maxlength?: number, rows?: number, disabled?: boolean,
 *           options?: Array<{ value: string, label: string }>, placeholder?: string,
 *           validate?: (value: string) => string|null, onInput?: (value: string) => void }} options
 * @returns {{ el: HTMLElement, control: HTMLElement, getValue: () => string, setValue: (v: string) => void,
 *             setError: (message: string|null) => void, validate: () => boolean, setDisabled: (d: boolean) => void }}
 */
export function createFormField({
  label,
  name,
  type = 'text',
  as = 'input',
  value = '',
  required = false,
  hint,
  autocomplete,
  inputmode,
  maxlength,
  rows,
  disabled = false,
  options = [],
  placeholder,
  validate,
  onInput,
} = {}) {
  if (!label || !name) throw new Error('createFormField(): label and name are required');
  counter += 1;
  const id = `sf-field-${name}-${counter}`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  const hintEl = hint ? h('p', { class: 'c-field__hint', id: hintId }, hint) : null;
  const errorEl = h('p', { class: 'c-field__error', id: errorId, role: 'alert' }); // announced when it appears
  errorEl.hidden = true;

  const common = {
    class: 'c-field__control',
    id,
    name,
    required: required || undefined,
    disabled: disabled || undefined,
    autocomplete,
    'aria-describedby': hint ? hintId : undefined,
  };
  let control;
  if (as === 'textarea') {
    control = h('textarea', { ...common, rows: rows ?? 4, maxlength, placeholder }, []);
    control.value = value;
  } else if (as === 'select') {
    control = h(
      'select',
      common,
      options.map((o) => h('option', { value: o.value }, o.label)),
    );
    control.value = value;
  } else {
    control = h('input', { ...common, type, inputmode, maxlength, placeholder });
    control.value = value;
  }

  const labelEl = h('label', { class: 'c-field__label', for: id }, [label, required ? h('span', { class: 'c-field__required', 'aria-hidden': 'true' }, ' *') : null]);
  const el = h('div', { class: 'c-field' }, [labelEl, hintEl, control, errorEl]);

  function setError(message) {
    const has = typeof message === 'string' && message !== '';
    errorEl.textContent = has ? message : '';
    errorEl.hidden = !has;
    if (has) {
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', hint ? `${hintId} ${errorId}` : errorId);
    } else {
      control.removeAttribute('aria-invalid');
      if (hint) control.setAttribute('aria-describedby', hintId);
      else control.removeAttribute('aria-describedby');
    }
  }

  function check() {
    const text = control.value;
    let message = null;
    if (required && text.trim() === '') message = `${label} is required.`;
    else if (typeof validate === 'function') message = validate(text);
    setError(message || null);
    return !message;
  }

  control.addEventListener('input', () => {
    if (control.getAttribute('aria-invalid') === 'true') check(); // clear the message as soon as the value is fixed
    onInput?.(control.value);
  });
  control.addEventListener('blur', () => {
    if (control.value !== '' || required) check();
  });

  return {
    el,
    control,
    getValue: () => control.value,
    setValue(next) {
      control.value = String(next ?? '');
    },
    setError,
    validate: check,
    setDisabled(next) {
      control.disabled = Boolean(next);
    },
  };
}

// END OF FILE
