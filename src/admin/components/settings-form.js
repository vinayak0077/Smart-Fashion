// @path: src/admin/components/settings-form.js
/**
 * Settings form for ONE section (PLAN_P8_settings 012). The browser only checks and explains (settings-model.js);
 * the database checks every save again and allows only the listed keys.
 * createSettingsForm({ section, stored }) -> { el, getForm(), setErrors(errors), focusFirst() }
 *   stored = { key: { value, version } } as adminSettingsService.load() returns it.
 *   getForm() returns { key: text } (switches give 'true' / 'false') as buildSectionChanges() expects.
 *   setErrors({ key: message }) shows messages under the fields; returns true when at least one field matched.
 */
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import { displayValue, toFormValue } from '../lib/settings-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/settings.css';

function hintFor(field) {
  const parts = [field.help];
  if (field.defaultValue !== undefined) parts.push(`Built-in default: ${displayValue(field, field.defaultValue)}.`);
  if (field.scope === 'private') parts.push('Private: customers never see this.');
  return parts.filter(Boolean).join(' ');
}

function checkbox(field, checked) {
  const input = h('input', { type: 'checkbox', name: field.key });
  input.checked = Boolean(checked);
  const error = h('span', { class: 'a-settings__error', role: 'alert' });
  error.hidden = true;
  const text = h('span', { class: 'a-settings__check-text' }, [
    h('span', {}, field.label),
    h('span', { class: 'a-settings__hint' }, hintFor(field)),
    error,
  ]);
  return {
    el: h('label', { class: 'a-settings__check' }, [input, text]),
    getValue: () => (input.checked ? 'true' : 'false'),
    setError(message) {
      error.textContent = message || '';
      error.hidden = !message;
    },
    control: input,
  };
}

function textField(field, value) {
  const multi = field.type === 'multiline' || field.type === 'markdown';
  const options = {
    label: field.label,
    name: field.key,
    required: field.required === true,
    autocomplete: 'off',
    value,
    hint: hintFor(field),
  };
  if (field.max && field.type !== 'int') options.maxlength = field.max;
  if (field.type === 'int') options.inputmode = 'numeric';
  if (multi) {
    options.as = 'textarea';
    options.rows = field.type === 'markdown' ? 8 : 3;
  }
  if (field.type === 'links') {
    options.as = 'textarea';
    options.rows = 4;
  }
  return createFormField(options);
}

/** @param {{ section: object, stored?: object }} options */
export function createSettingsForm({ section, stored = {} } = {}) {
  const controls = {};
  const rows = section.fields.map((field) => {
    const value = toFormValue(field, stored?.[field.key]?.value);
    const control = field.type === 'bool' ? checkbox(field, value === 'true') : textField(field, value);
    controls[field.key] = control;
    return control.el;
  });

  return {
    el: h('div', { class: 'a-settings__form' }, rows),
    getForm() {
      const out = {};
      for (const [key, control] of Object.entries(controls)) out[key] = control.getValue();
      return out;
    },
    setErrors(errors) {
      let matched = false;
      for (const [key, control] of Object.entries(controls)) {
        const message = errors && typeof errors[key] === 'string' ? errors[key] : null;
        control.setError(message);
        if (message) matched = true;
      }
      return matched;
    },
    focusFirst() {
      const first = Object.values(controls)[0];
      first?.control?.focus();
    },
  };
}

// END OF FILE
