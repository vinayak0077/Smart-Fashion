/**
 * Track order page entry (PLAN_P5 021): order number + checkout email + CAPTCHA -> a read-only view of that order.
 * A wrong number and a wrong email give the same answer from the server, so nothing here reveals which part was wrong.
 * Uses orderService.trackOrder (Edge Function lookup-guest-order). The answer is shown with the shared order-details component.
 * Needs file 027 (the repository maps the server's order to the normal Order shape).
 */
import { initPage } from '../core/bootstrap.js';
import { announce } from '../core/a11y.js';
import { h } from '../core/dom.js';
import { userMessage } from '../core/errors.js';
import { formatMoney } from '../core/money.js';
import { getQuery } from '../core/router.js';
import { isEmail } from '../core/validate.js';
import { createCaptcha } from '../components/captcha.js';
import { createFormField } from '../components/form-field.js';
import { createOrderDetails } from '../components/order-details.js';
import { orderService } from '../services/order-service.js';
import { confirmationView } from './lib/order-view.js';
import '../styles/pages/track-order.css';

const SECURITY_CHECK_TEXT = 'Please complete the security check.';

async function start() {
  const state = await initPage();
  if (!state) return;
  const formRoot = document.getElementById('track-form');
  const resultRoot = document.getElementById('track-result');
  if (!formRoot || !resultRoot) return;

  const captcha = createCaptcha();
  const orderField = createFormField({
    label: 'Order number',
    name: 'orderNumber',
    required: true,
    autocomplete: 'off',
    maxlength: 40,
    value: (getQuery().get('order') ?? '').trim().slice(0, 40),
    validate: (v) => (v.trim() ? null : 'Enter your order number.'),
  });
  const emailField = createFormField({
    label: 'Email address',
    name: 'email',
    type: 'email',
    required: true,
    autocomplete: 'email',
    inputmode: 'email',
    maxlength: 254,
    value: state.session?.email ?? '',
    validate: (v) => (isEmail(v.trim()) ? null : 'Enter the email address used at checkout.'),
  });
  const message = h('p', { class: 'l-track-order__message', role: 'alert' });
  message.hidden = true;
  const submit = h('button', { class: 'c-button c-button--primary', type: 'submit' }, 'Find my order');
  const form = h('form', { class: 'l-track-order__fields', novalidate: true, 'aria-label': 'Find your order' }, [orderField.el, emailField.el, captcha.el, message, submit]);
  formRoot.replaceChildren(form);

  function showMessage(text) {
    message.textContent = text;
    message.hidden = !text;
  }

  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    showMessage('');
    resultRoot.replaceChildren();
    const okOrder = orderField.validate();
    const okEmail = emailField.validate();
    if (!okOrder || !okEmail) {
      (okOrder ? emailField : orderField).control.focus();
      return;
    }
    const token = captcha.getToken();
    if (captcha.enabled && !token) {
      showMessage(SECURITY_CHECK_TEXT);
      return;
    }
    busy = true;
    submit.disabled = true;
    submit.textContent = 'Looking...';
    try {
      const order = await orderService.trackOrder(orderField.getValue().trim(), emailField.getValue().trim(), token || undefined);
      const details = createOrderDetails({ formatMoney });
      details.update(order);
      resultRoot.replaceChildren(details.el);
      announce(`Found order ${order.order_number}. ${confirmationView(order).title}.`);
      details.el.scrollIntoView?.({ block: 'start' });
    } catch (error) {
      showMessage(userMessage(error));
    } finally {
      captcha.reset(); // a CAPTCHA answer works once
      busy = false;
      submit.disabled = false;
      submit.textContent = 'Find my order';
    }
  });
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'track-order') {
  start();
}

// END OF FILE
