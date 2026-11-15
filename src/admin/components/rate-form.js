// @path: src/admin/components/rate-form.js
/**
 * Rate form (PLAN_P8_shipping 014): zone, method, label, charge, free-delivery level, delivery days, on/off.
 * The browser only checks and explains (shipping-model.js). quote_cart (database) works out the real price.
 * createRateForm({ initial?, zones, zoneId? }) -> { el, getForm(), setErrors(errors), focusFirst() }
 *   initial = a rate row from the service (name, estimated_min_days, estimated_max_days ...) or null.
 *   getForm() returns the TEXT values validateRate() expects (label, charge, free_above, min_days, max_days ...).
 */
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import { describeRate, LIMITS, minorToRupees, RATE_METHODS, validateRate } from '../lib/shipping-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/shipping.css';

const METHOD_LABELS = { standard: 'Standard delivery', express: 'Express delivery' };

/**
 * @param {{ initial?: object|null, zones?: object[], zoneId?: string|null }} [options]
 */
export function createRateForm({ initial = null, zones = [], zoneId = null } = {}) {
  const summary = h('p', { class: 'a-shipping__note', 'aria-live': 'polite' });

  function getForm() {
    return {
      zone_id: fields.zone_id.getValue(),
      method: fields.method.getValue(),
      label: fields.label.getValue(),
      charge: fields.charge.getValue(),
      free_above: fields.free_above.getValue(),
      min_days: fields.min_days.getValue(),
      max_days: fields.max_days.getValue(),
      is_active: active.checked,
    };
  }

  function refresh() {
    const check = validateRate(getForm());
    summary.textContent = check.ok
      ? describeRate(check.value)
      : 'Fill in the rate details to see, in plain words, what customers will be charged.';
  }

  const fields = {
    zone_id: createFormField({
      label: 'Zone',
      name: 'zone_id',
      as: 'select',
      required: true,
      value: initial?.zone_id || zoneId || zones[0]?.id || '',
      options: zones.map((z) => ({ value: z.id, label: z.name })),
      disabled: Boolean(initial),
      hint: initial ? 'The zone of a rate cannot change. Add a new rate instead.' : 'Each zone can have one standard and one express rate.',
      onInput: refresh,
    }),
    method: createFormField({
      label: 'Delivery type',
      name: 'method',
      as: 'select',
      required: true,
      value: initial?.method || RATE_METHODS[0],
      options: RATE_METHODS.map((value) => ({ value, label: METHOD_LABELS[value] || value })),
      disabled: Boolean(initial),
      hint: initial ? 'The delivery type of a rate cannot change. Add a new rate instead.' : undefined,
      onInput: refresh,
    }),
    label: createFormField({ label: 'Label shown to customers (optional)', name: 'label', maxlength: LIMITS.label, autocomplete: 'off', value: initial?.name || '', hint: 'Leave empty to use "Standard" or "Express".', onInput: refresh }),
    charge: createFormField({ label: 'Delivery charge (Rs)', name: 'charge', inputmode: 'decimal', autocomplete: 'off', required: true, value: initial ? minorToRupees(initial.charge_minor) : '', hint: 'For example 49. Enter 0 for free delivery.', onInput: refresh }),
    free_above: createFormField({
      label: 'Free delivery from (Rs)',
      name: 'free_above',
      inputmode: 'decimal',
      autocomplete: 'off',
      value: initial && initial.free_above_minor ? minorToRupees(initial.free_above_minor) : '',
      hint: 'Orders of goods at or above this amount get free delivery. Leave empty for no free-delivery level.',
      onInput: refresh,
    }),
    min_days: createFormField({ label: 'Earliest delivery (days)', name: 'min_days', inputmode: 'numeric', autocomplete: 'off', required: true, value: initial ? String(initial.estimated_min_days ?? '') : '', hint: 'Whole days, 0 to 60.', onInput: refresh }),
    max_days: createFormField({ label: 'Latest delivery (days)', name: 'max_days', inputmode: 'numeric', autocomplete: 'off', required: true, value: initial ? String(initial.estimated_max_days ?? '') : '', hint: 'Whole days, 0 to 60.', onInput: refresh }),
  };

  const active = h('input', { type: 'checkbox', name: 'is_active' });
  active.checked = initial ? initial.is_active !== false : true;
  active.addEventListener('change', refresh);
  const activeEl = h('label', { class: 'a-shipping__check' }, [
    active,
    h('span', { class: 'a-shipping__check-text' }, [h('span', {}, 'Rate is switched on'), h('span', { class: 'a-shipping__check-hint' }, 'Switch off to hide this rate at checkout without deleting it.')]),
  ]);

  const form = h('div', { class: 'a-shipping__form' }, [
    fields.zone_id.el,
    fields.method.el,
    fields.label.el,
    h('div', { class: 'a-shipping__pair' }, [fields.charge.el, fields.free_above.el]),
    h('div', { class: 'a-shipping__pair' }, [fields.min_days.el, fields.max_days.el]),
    activeEl,
    h('h3', { class: 'a-orders__subheading' }, 'What customers see'),
    summary,
  ]);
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
      fields.charge.control.focus();
    },
  };
}

// END OF FILE
