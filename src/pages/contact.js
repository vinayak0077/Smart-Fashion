// @path: src/pages/contact.js
/**
 * contact.js (PLAN_P6 036): the contact / support form (PART 5.10.6).
 *  - Fields: name, email, phone (optional), request type, order number (a list of your orders when signed in, typed when not),
 *    message. Guests also pass the CAPTCHA (when one is configured). Rules come from pages/lib/support-form-state.js.
 *  - Sends through supportService.submitRequest (Edge Function submit-support: rate limited, the server checks everything again).
 *  - Success state shows the reference number (ticket number). One idempotency key per form: a double click is one request.
 *  - Store details (name, email, phone, hours) come from public settings; a missing key is simply not shown (DECISIONS_LOG P6-19).
 *  - Attachments are not offered yet: the project has no support-file upload function (P6-19).
 */
import { initPage } from '../core/bootstrap.js';
import { h } from '../core/dom.js';
import { announce } from '../core/a11y.js';
import { toast } from '../components/toast.js';
import { createFormField } from '../components/form-field.js';
import { createCaptcha } from '../components/captcha.js';
import { contentService } from '../services/content-service.js';
import { orderService } from '../services/order-service.js';
import { profileService } from '../services/profile-service.js';
import { supportService } from '../services/support-service.js';
import { MESSAGE_MAX, SUPPORT_TYPES, toSupportPayload, validateSupportForm } from './lib/support-form-state.js';
import '../styles/pages/contact.css';

function storeDetails(settings) {
  const rows = [];
  const add = (label, value, href) => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text) rows.push(h('li', {}, [h('strong', {}, `${label}: `), href ? h('a', { href: `${href}${text.replace(/\s+/g, '')}` }, text) : text]));
  };
  add('Email', settings.support_email, 'mailto:');
  add('Phone', settings.support_phone, 'tel:');
  add('Hours', settings.business_hours);
  if (rows.length === 0) return null;
  const name = typeof settings.store_name === 'string' && settings.store_name.trim() ? settings.store_name.trim() : 'Smart Fashion';
  return h('aside', { class: 'c-contact__details', 'aria-labelledby': 'sf-contact-details' }, [h('h2', { id: 'sf-contact-details' }, name), h('ul', {}, rows)]);
}

function successPanel(reference, signedIn) {
  return h('section', { class: 'c-contact__success', role: 'status' }, [
    h('h2', {}, 'Thank you. We received your message.'),
    h('p', {}, ['Your reference number is ', h('strong', {}, reference || 'not available'), '. Keep it if you write to us again. We reply by email.']),
    signedIn ? h('p', {}, [h('a', { href: '/account/support' }, 'See your support requests')]) : null,
    h('p', {}, [h('a', { href: '/shop' }, 'Continue shopping')]),
  ]);
}

async function main() {
  const boot = await initPage();
  if (!boot) return;
  const session = boot.session;
  const main = document.getElementById('main');
  document.title = 'Contact us - Smart Fashion';

  // Optional extras: each one may fail without stopping the page.
  const [settingsResult, profileResult, ordersResult] = await Promise.allSettled([
    contentService.getPublicSettings(),
    session ? profileService.getProfile() : Promise.reject(new Error('guest')),
    session ? orderService.listMyOrders({ page: 1 }) : Promise.reject(new Error('guest')),
  ]);
  const settings = settingsResult.status === 'fulfilled' && settingsResult.value ? settingsResult.value : {};
  const orders = ordersResult.status === 'fulfilled' && Array.isArray(ordersResult.value?.items) ? ordersResult.value.items : [];

  const name = createFormField({ label: 'Your name', name: 'name', required: true, autocomplete: 'name', maxlength: 100, value: profileResult.status === 'fulfilled' ? profileResult.value?.full_name ?? '' : '' });
  const email = createFormField({ label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'email', maxlength: 254, value: session?.email ?? '', hint: 'We reply to this address.' });
  const phone = createFormField({ label: 'Mobile number (optional)', name: 'phone', type: 'tel', autocomplete: 'tel', inputmode: 'tel' });
  const type = createFormField({
    label: 'What is your message about?',
    name: 'type',
    as: 'select',
    required: true,
    options: [{ value: '', label: 'Choose one' }, ...SUPPORT_TYPES.map((t) => ({ value: t.key, label: t.label }))],
  });
  const orderNumber =
    session && orders.length > 0
      ? createFormField({
          label: 'Related order (optional)',
          name: 'order_number',
          as: 'select',
          options: [{ value: '', label: 'Not about a specific order' }, ...orders.map((o) => ({ value: o.order_number, label: `Order ${o.order_number}` }))],
        })
      : createFormField({ label: 'Order number (optional)', name: 'order_number', maxlength: 30, hint: 'For example the number in your confirmation email.' });
  const message = createFormField({ label: 'Your message', name: 'message', as: 'textarea', required: true, rows: 6, maxlength: MESSAGE_MAX, hint: `At least 10 and at most ${MESSAGE_MAX} characters.` });
  const captcha = session ? null : createCaptcha();

  const error = h('p', { class: 'c-contact__error', role: 'alert' });
  const send = h('button', { type: 'submit', class: 'c-button c-button--primary' }, 'Send message');
  const form = h('form', { class: 'c-contact__form', novalidate: true }, [
    name.el,
    email.el,
    phone.el,
    type.el,
    orderNumber.el,
    message.el,
    captcha ? captcha.el : null,
    error,
    h('div', {}, [send]),
  ]);

  const idempotencyKey = crypto.randomUUID();
  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    error.textContent = '';
    const check = validateSupportForm({
      name: name.getValue(),
      email: email.getValue(),
      phone: phone.getValue(),
      type: type.getValue(),
      order_number: orderNumber.getValue(),
      message: message.getValue(),
    });
    const fields = { name, email, phone, type, order_number: orderNumber, message };
    for (const [key, field] of Object.entries(fields)) field.setError(check.errors[key] || null);
    if (!check.ok) {
      const first = Object.keys(fields).find((key) => check.errors[key]);
      fields[first]?.control.focus();
      return;
    }
    const token = captcha ? captcha.getToken() : undefined;
    if (captcha?.enabled && !token) {
      error.textContent = 'Please complete the security check first.';
      return;
    }
    busy = true;
    send.disabled = true;
    try {
      const result = await supportService.submitRequest({ ...toSupportPayload(check.clean), captchaToken: token || undefined }, idempotencyKey);
      announce('Your message was sent.');
      form.replaceWith(successPanel(result?.ticketNumber, Boolean(session)));
      captcha?.destroy();
      document.querySelector('.c-contact__success h2')?.setAttribute('tabindex', '-1');
      document.querySelector('.c-contact__success h2')?.focus();
    } catch (e) {
      busy = false;
      send.disabled = false;
      captcha?.reset();
      error.textContent = e?.message || 'We could not send your message. Please try again.';
      toast.fromError(e);
    }
  });

  main.replaceChildren(
    h('div', { class: 'c-contact' }, [
      h('h1', { class: 'c-contact__title' }, 'Contact us'),
      h('p', { class: 'c-contact__intro' }, 'Tell us how we can help. We reply by email.'),
      h('div', { class: 'c-contact__layout' }, [form, storeDetails(settings)]),
    ]),
  );
}

main();

// END OF FILE
