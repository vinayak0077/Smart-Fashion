// @path: src/admin/components/zone-form.js
/**
 * Zone form (PLAN_P8_shipping 013): name, states (official names, comma separated), default switch, on/off switch.
 * The browser only checks and explains (shipping-model.js, pincode-model.js). The database checks every save again.
 * createZoneForm({ initial? }) -> { el, getForm(), setErrors(errors), focusFirst() }
 *   getForm() returns { name, states (text), is_default, is_active } as validateZone() expects.
 *   setErrors({ field: message }) shows messages under the fields; returns true when at least one field matched.
 */
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import { parseStateList } from '../lib/pincode-model.js';
import { LIMITS } from '../lib/shipping-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/shipping.css';

function checkbox({ name, label, hint, checked, onChange }) {
  const input = h('input', { type: 'checkbox', name });
  input.checked = Boolean(checked);
  input.addEventListener('change', onChange);
  const text = h('span', { class: 'a-shipping__check-text' }, [h('span', {}, label), hint ? h('span', { class: 'a-shipping__check-hint' }, hint) : null]);
  return { input, el: h('label', { class: 'a-shipping__check' }, [input, text]) };
}

/** @param {{ initial?: object|null }} [options]  initial = a zone row from the service (or null for a new zone) */
export function createZoneForm({ initial = null } = {}) {
  const note = h('p', { class: 'a-shipping__note', 'aria-live': 'polite' });

  function getForm() {
    return {
      name: fields.name.getValue(),
      states: fields.states.getValue(),
      is_default: isDefault.input.checked,
      is_active: active.input.checked,
    };
  }

  function refresh() {
    const { states, unknown } = parseStateList(fields.states.getValue());
    if (unknown.length) note.textContent = `Not recognised: ${unknown.join(', ')}. Use the full official state name.`;
    else if (states.length) note.textContent = `${states.length} ${states.length === 1 ? 'state' : 'states'} in this zone: ${states.join(', ')}.`;
    else note.textContent = isDefault.input.checked ? 'The default zone covers every state not listed in another zone.' : 'Type at least one state.';
  }

  const fields = {
    name: createFormField({ label: 'Zone name', name: 'name', required: true, maxlength: LIMITS.zoneName, autocomplete: 'off', value: initial?.name || '', hint: 'For example "North India" or "Rest of India".', onInput: refresh }),
    states: createFormField({
      label: 'States in this zone',
      name: 'states',
      autocomplete: 'off',
      value: Array.isArray(initial?.states) ? initial.states.join(', ') : '',
      hint: 'Full official names, separated by commas, for example "Punjab, Haryana, Delhi". A state can belong to one zone only.',
      onInput: refresh,
    }),
  };
  const isDefault = checkbox({ name: 'is_default', label: 'Default zone', hint: 'Used for every state that is not in another zone. Only one zone can be the default.', checked: initial?.is_default === true, onChange: refresh });
  const active = checkbox({ name: 'is_active', label: 'Zone is switched on', hint: 'Switch off to stop delivering here without deleting it. The default zone must stay on.', checked: initial ? initial.is_active !== false : true, onChange: refresh });

  const form = h('div', { class: 'a-shipping__form' }, [fields.name.el, fields.states.el, note, isDefault.el, active.el]);
  refresh();

  return {
    el: form,
    getForm,
    setErrors(errors) {
      let matched = false;
      for (const [key, field] of Object.entries(fields)) {
        const message = errors && typeof errors[key] === 'string' ? errors[key] : null;
        field.setError(message);
        if (message) matched = true;
      }
      return matched;
    },
    focusFirst() {
      fields.name.control.focus();
    },
  };
}

// END OF FILE
