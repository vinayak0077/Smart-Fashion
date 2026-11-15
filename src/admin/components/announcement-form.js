// @path: src/admin/components/announcement-form.js
/**
 * announcement-form.js (PLAN_P8_content 022): the form for one announcement bar (the thin message line at the top of the shop).
 * createAnnouncementForm({ initial? }) -> { el, getForm(), setErrors(errors), focusFirst() }
 * getForm() returns { message, link_url, is_active (boolean), starts_at, ends_at } for section-model.js validateBar().
 * Times are typed as India time (datetime-local). The service and the database check everything again.
 */
import { h } from '../../core/dom.js';
import { createFormField } from '../../components/form-field.js';
import { BAR_MESSAGE_MAX } from '../lib/section-model.js';
import { toLocalInput } from '../lib/content-model.js';

/** @param {{ initial?: object }} options */
export function createAnnouncementForm({ initial } = {}) {
  const start = initial || {};
  const f = {
    message: createFormField({ label: 'Message', name: 'message', as: 'textarea', rows: 2, value: start.message || '', required: true, maxlength: BAR_MESSAGE_MAX, hint: 'Short and plain, for example "Free delivery over Rs 1,999".' }),
    link_url: createFormField({ label: 'Link', name: 'link_url', value: start.link_url || '', maxlength: 500, hint: 'A page on this site such as /collections/new, or a full https:// address. Optional.' }),
    is_active: createFormField({ label: 'Switched', name: 'is_active', as: 'select', value: start.is_active === false ? 'off' : 'on', options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }], hint: 'An "On" bar still follows its start and end times.' }),
    starts_at: createFormField({ label: 'Start (India time)', name: 'starts_at', type: 'datetime-local', value: toLocalInput(start.starts_at) || '', hint: 'Optional. Empty means from now.' }),
    ends_at: createFormField({ label: 'End (India time)', name: 'ends_at', type: 'datetime-local', value: toLocalInput(start.ends_at) || '', hint: 'Optional. Empty means no end.' }),
  };
  const order = ['message', 'link_url', 'is_active', 'starts_at', 'ends_at'];
  const el = h('form', { class: 'a-content-form' }, order.map((k) => f[k].el));
  el.setAttribute('novalidate', '');
  el.addEventListener('submit', (e) => e.preventDefault());

  return {
    el,
    getForm() {
      const form = Object.fromEntries(order.map((k) => [k, f[k].getValue()]));
      form.is_active = form.is_active !== 'off';
      return form;
    },
    setErrors: (errors = {}) => order.forEach((k) => f[k].setError(errors[k] || '')),
    focusFirst: () => f.message.control.focus(),
  };
}

// END OF FILE
