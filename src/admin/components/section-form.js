// @path: src/admin/components/section-form.js
/**
 * section-form.js (PLAN_P8_content 021): the form for a homepage section or a promotional banner.
 * createSectionForm({ kind: 'section' | 'banner', initial?, uploadImage? }) -> { el, getForm(), setErrors(errors), focusFirst() }
 * Section: only the settings the chosen type reads are shown (section-model.js fieldsFor). Banner: placement, title, picture, link, end time.
 * uploadImage(folder, file) -> { path, url } is passed in by the page (storage rules and size checks are in the adapter).
 * The browser only helps; the service and the database check everything again.
 */
import { h } from '../../core/dom.js';
import { createFormField } from '../../components/form-field.js';
import { fieldsFor, SECTION_TYPES, sectionTypeLabel } from '../lib/section-model.js';
import { toLocalInput } from '../lib/content-model.js';
import { userMessage } from '../../core/errors.js';

/** A text field for a stored picture path plus an "Upload picture" button. */
function pictureField({ label, name, value, hint, folder, uploadImage }) {
  const field = createFormField({ label, name, value, maxlength: 500, hint });
  const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
  file.hidden = true;
  const button = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Upload picture');
  const note = h('p', { class: 'c-field__hint', role: 'status' });
  button.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const chosen = file.files && file.files[0];
    if (!chosen) return;
    if (typeof uploadImage !== 'function') {
      note.textContent = 'Picture upload is not available here.';
      return;
    }
    button.disabled = true;
    note.textContent = 'Uploading...';
    try {
      const result = await uploadImage(folder, chosen);
      field.setValue(result.path);
      field.setError('');
      note.textContent = 'Picture uploaded. Save to keep it.';
    } catch (error) {
      note.textContent = userMessage(error);
    } finally {
      button.disabled = false;
      file.value = '';
    }
  });
  const el = h('div', { class: 'a-content-picture' }, [field.el, h('div', { class: 'a-content-picture__row' }, [button, file]), note]);
  return { el, field };
}

/** @param {{ kind?: 'section'|'banner', initial?: object, uploadImage?: Function }} options */
export function createSectionForm({ kind = 'section', initial = {}, uploadImage } = {}) {
  const start = initial || {};
  const f = {};
  const wrappers = {};

  if (kind === 'banner') {
    f.placement = createFormField({ label: 'Where it shows', name: 'placement', value: start.placement || '', required: true, maxlength: 40, hint: 'Small letters, numbers and underscores, for example home_promo.' });
    f.title = createFormField({ label: 'Title', name: 'title', value: start.title || '', maxlength: 160 });
    const pic = pictureField({ label: 'Picture (stored path)', name: 'image_path', value: start.image_path || '', hint: 'Upload a JPG, PNG or WebP up to 2 MB. A banner needs a title or a picture.', folder: 'banners', uploadImage });
    f.image_path = pic.field;
    wrappers.image_path = pic.el;
    f.alt_text = createFormField({ label: 'Picture description', name: 'alt_text', value: start.alt_text || '', maxlength: 160, hint: 'Required when there is a picture.' });
    f.link_url = createFormField({ label: 'Link', name: 'link_url', value: start.link_url || '', maxlength: 500, hint: 'A page on this site such as /collections/new, or a full https:// address. Optional.' });
    f.unpublish_at = createFormField({ label: 'Stop showing at (India time)', name: 'unpublish_at', type: 'datetime-local', value: toLocalInput(start.unpublish_at) || '', hint: 'Optional.' });
    const order = ['placement', 'title', 'image_path', 'alt_text', 'link_url', 'unpublish_at'];
    const el = h('form', { class: 'a-content-form' }, order.map((k) => wrappers[k] || f[k].el));
    el.setAttribute('novalidate', '');
    el.addEventListener('submit', (e) => e.preventDefault());
    return {
      el,
      getForm: () => Object.fromEntries(order.map((k) => [k, f[k].getValue()])),
      setErrors: (errors = {}) => order.forEach((k) => f[k].setError(errors[k] || '')),
      focusFirst: () => f.placement.control.focus(),
    };
  }

  // Homepage section
  const type = SECTION_TYPES.includes(start.type) ? start.type : 'hero';
  f.type = createFormField({ label: 'Section type', name: 'type', as: 'select', value: type, options: SECTION_TYPES.map((v) => ({ value: v, label: sectionTypeLabel(v) })), onInput: () => refresh() });
  f.heading = createFormField({ label: 'Heading', name: 'heading', value: start.heading || '', maxlength: 120 });
  f.subheading = createFormField({ label: 'Supporting text', name: 'subheading', value: start.subheading || '', maxlength: 300 });
  f.text = createFormField({ label: 'Text', name: 'text', as: 'textarea', rows: 3, value: start.text || '', maxlength: 300 });
  f.slug = createFormField({ label: 'Collection address (slug)', name: 'slug', value: start.slug || '', maxlength: 100, hint: 'The address of an existing collection, for example summer-edit.' });
  f.limit = createFormField({ label: 'How many to show', name: 'limit', value: start.limit || '', inputmode: 'numeric', maxlength: 2, hint: 'Optional. Exploring up to 8; featured collection and new arrivals up to 12.' });
  const pic = pictureField({ label: 'Picture (stored path)', name: 'image_url', value: start.image_url || '', hint: 'Upload a JPG, PNG or WebP up to 2 MB. Optional.', folder: 'sections', uploadImage });
  f.image_url = pic.field;
  wrappers.image_url = pic.el;
  f.image_alt = createFormField({ label: 'Picture description', name: 'image_alt', value: start.image_alt || '', maxlength: 160, hint: 'Required when there is a picture.' });
  f.cta_label = createFormField({ label: 'Button text', name: 'cta_label', value: start.cta_label || '', maxlength: 40, hint: 'Fill in both the button text and its link, or leave both empty.' });
  f.cta_url = createFormField({ label: 'Button link', name: 'cta_url', value: start.cta_url || '', maxlength: 500 });

  const settingKeys = ['heading', 'subheading', 'text', 'slug', 'limit', 'image_url', 'image_alt', 'cta_label', 'cta_url'];
  const keyFor = (key) => (key === 'image_url' || key === 'image_alt' ? 'image' : key === 'cta_label' || key === 'cta_url' ? 'cta' : key);
  const show = (key) => wrappers[key] || f[key].el;

  function refresh() {
    const allowed = fieldsFor(f.type.getValue());
    for (const key of settingKeys) show(key).hidden = !allowed.includes(keyFor(key));
  }

  const el = h('form', { class: 'a-content-form' }, [f.type.el, ...settingKeys.map(show)]);
  el.setAttribute('novalidate', '');
  el.addEventListener('submit', (e) => e.preventDefault());
  refresh();

  const all = ['type', ...settingKeys];
  return {
    el,
    getForm: () => Object.fromEntries(all.map((k) => [k, f[k].getValue()])),
    setErrors: (errors = {}) => all.forEach((k) => f[k].setError(errors[k] || '')),
    focusFirst: () => f.type.control.focus(),
  };
}

// END OF FILE
