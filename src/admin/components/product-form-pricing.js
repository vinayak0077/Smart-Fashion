// @path: src/admin/components/product-form-pricing.js
/**
 * product-form-pricing.js (PLAN_P8-B 025): regular price, sale price with its dates, tax class.
 * Prices are typed in rupees. A sale needs a price AND both dates; clear all three to end it. Weight is set per size (variants section).
 * createPricingSection({ ref, form }) -> { el, getValue(), setErrors(map) }
 */
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import '../../styles/components/basics.css';
import '../../styles/admin/product-form.css';

/** @param {{ ref: { taxClasses: Array<{ id: string, name: string, rate_bp?: number }> }, form?: object }} options */
export function createPricingSection({ ref, form = {} }) {
  const taxOptions = [
    { value: '', label: 'Choose a tax class' },
    ...ref.taxClasses.map((t) => ({ value: t.id, label: Number.isInteger(t.rate_bp) ? `${t.name} (${t.rate_bp / 100}%)` : t.name })),
  ];
  const fields = {
    base_price: createFormField({ label: 'Regular price (\u20B9)', name: 'base_price', required: true, inputmode: 'decimal', value: form.base_price || '', hint: 'In rupees, for example 1299 or 1299.50. Tax is included in the shop price.', autocomplete: 'off' }),
    sale_price: createFormField({ label: 'Sale price (\u20B9)', name: 'sale_price', inputmode: 'decimal', value: form.sale_price || '', hint: 'Optional. Must be lower than the regular price.', autocomplete: 'off' }),
    sale_start: createFormField({ label: 'Sale starts', name: 'sale_start', type: 'datetime-local', value: form.sale_start || '' }),
    sale_end: createFormField({ label: 'Sale ends', name: 'sale_end', type: 'datetime-local', value: form.sale_end || '' }),
    tax_class_id: createFormField({ label: 'Tax class', name: 'tax_class_id', as: 'select', options: taxOptions, value: form.tax_class_id || '', hint: 'Needed before the product can be published.' }),
  };
  const el = h('div', { class: 'a-pform__fields' }, [
    fields.base_price.el,
    h('div', { class: 'a-pform__row' }, [fields.sale_price.el, fields.sale_start.el, fields.sale_end.el]),
    fields.tax_class_id.el,
  ]);
  return {
    el,
    getValue: () => Object.fromEntries(Object.entries(fields).map(([key, f]) => [key, f.getValue()])),
    setErrors(map = {}) {
      Object.entries(fields).forEach(([key, f]) => f.setError(map[key] || ''));
    },
  };
}

// END OF FILE
