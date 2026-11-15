// @path: src/admin/components/product-form-basics.js
/**
 * product-form-basics.js (PLAN_P8-B 024): name, web address name (slug), descriptions, categories, collections, status, schedule.
 * createBasicsSection({ ref, form, isNew }) -> { el, getValue(), setErrors(map) }. Also exports createCheckGroup (a labelled
 * group of tick boxes) which the other sections reuse. Validation is done by the service; errors arrive through setErrors.
 */
import { createFormField } from '../../components/form-field.js';
import { h } from '../../core/dom.js';
import { STATUSES, STATUS_LABELS } from '../lib/product-model.js';
import { slugify } from '../lib/slug.js';
import '../../styles/components/basics.css';
import '../../styles/admin/product-form.css';

let groupCounter = 0;

/** @param {{ legend: string, name: string, options: Array<{ value: string, label: string }>, selected?: string[], hint?: string, emptyText?: string }} o */
export function createCheckGroup({ legend, name, options, selected = [], hint, emptyText = 'Nothing to choose from yet.' }) {
  groupCounter += 1;
  const boxes = options.map((option, i) => {
    const input = h('input', { type: 'checkbox', name, id: `sf-${name}-${groupCounter}-${i}` });
    input.value = option.value;
    input.checked = selected.includes(option.value);
    return { option, input };
  });
  const error = h('p', { class: 'c-field__error', role: 'alert' });
  error.hidden = true;
  const el = h('fieldset', { class: 'a-pform__group' }, [
    h('legend', { class: 'c-field__label' }, legend),
    hint ? h('p', { class: 'c-field__hint' }, hint) : null,
    boxes.length
      ? h('div', { class: 'a-pform__checks' }, boxes.map(({ option, input }) => h('label', { class: 'a-pform__check', for: input.id }, [input, ` ${option.label}`])))
      : h('p', { class: 'c-field__hint' }, emptyText),
    error,
  ]);
  return {
    el,
    getValue: () => boxes.filter((b) => b.input.checked).map((b) => b.option.value),
    setError(message) {
      error.textContent = message || '';
      error.hidden = !message;
    },
  };
}

/** @param {{ ref: { categories: object[], collections: object[] }, form?: object, isNew?: boolean }} options */
export function createBasicsSection({ ref, form = {}, isNew = true }) {
  const fields = {
    name: createFormField({ label: 'Product name', name: 'name', required: true, maxlength: 200, value: form.name || '', autocomplete: 'off' }),
    slug: createFormField({ label: 'Web address name (slug)', name: 'slug', maxlength: 80, value: form.slug || '', hint: 'Part of the product page address. Leave empty to make it from the name.', autocomplete: 'off' }),
    short_description: createFormField({ label: 'Short description', name: 'short_description', as: 'textarea', rows: 2, maxlength: 300, value: form.short_description || '', hint: 'One or two sentences shown on product cards.' }),
    description_md: createFormField({ label: 'Full description', name: 'description_md', as: 'textarea', rows: 8, maxlength: 20000, value: form.description_md || '' }),
    status: createFormField({
      label: 'Status',
      name: 'status',
      as: 'select',
      options: STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
      value: form.status || 'draft',
      hint: 'Draft is hidden from the shop. Published needs a tax class, a category and at least one active size.',
    }),
    publish_at: createFormField({ label: 'Go live at (optional)', name: 'publish_at', type: 'datetime-local', value: form.publish_at || '', hint: 'For a published product: it appears in the shop at this time. Leave empty to show it at once.' }),
  };

  let slugTouched = !isNew;
  fields.slug.control.addEventListener('input', () => {
    slugTouched = true;
  });
  fields.name.control.addEventListener('input', () => {
    if (!slugTouched) fields.slug.setValue(slugify(fields.name.getValue()));
  });

  const byId = new Map(ref.categories.map((c) => [c.id, c]));
  const categoryOptions = ref.categories.map((c) => ({
    value: c.id,
    label: c.parent_id && byId.get(c.parent_id) ? `${byId.get(c.parent_id).name} / ${c.name}` : c.name,
  }));
  const categories = createCheckGroup({ legend: 'Categories', name: 'category_ids', options: categoryOptions, selected: form.category_ids || [], hint: 'A product can be in several categories.', emptyText: 'No categories yet. Add one on the Categories page first.' });
  const collections = createCheckGroup({
    legend: 'Collections',
    name: 'collection_ids',
    options: ref.collections.map((c) => ({ value: c.id, label: c.name })),
    selected: form.collection_ids || [],
    hint: 'Hand-picked collections only (new arrivals, featured, and so on).',
    emptyText: 'No hand-picked collections yet.',
  });

  const el = h('div', { class: 'a-pform__fields' }, [
    fields.name.el, fields.slug.el, fields.short_description.el, fields.description_md.el, categories.el, collections.el, fields.status.el, fields.publish_at.el,
  ]);

  return {
    el,
    getValue: () => ({
      name: fields.name.getValue(),
      slug: fields.slug.getValue(),
      short_description: fields.short_description.getValue(),
      description_md: fields.description_md.getValue(),
      status: fields.status.getValue(),
      publish_at: fields.publish_at.getValue(),
      category_ids: categories.getValue(),
      collection_ids: collections.getValue(),
    }),
    setErrors(map = {}) {
      Object.entries(fields).forEach(([key, f]) => f.setError(map[key] || ''));
      categories.setError(map.category_ids || '');
      collections.setError(map.collection_ids || '');
    },
  };
}

// END OF FILE
