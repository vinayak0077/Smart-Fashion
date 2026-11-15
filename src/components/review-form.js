// @path: src/components/review-form.js
/**
 * review-form.js (PLAN_P6 039): review submission and editing (PART 5.10.11, D16).
 *   createReviewForm({ productId, productName?, existing?, onDone?, onCancel? }) -> { el }
 *   existing = { rating, title, body } of the customer's own review (edit mode; it goes back to "pending").
 *   onDone(message) runs when the customer closes the success message; onCancel() when they press Cancel.
 * It imports reviewService itself (like return-flow.js). The server (submit-review) decides again:
 * verified purchase only, one review per product, moderation. Nothing is shown as saved until the server says so.
 * All text is set as text, never as HTML.
 */
import { h } from '../core/dom.js';
import { userMessage } from '../core/errors.js';
import { REVIEW_PENDING_MESSAGE, TEXT_MAX, TITLE_MAX, textCounter, validateReview } from '../pages/lib/review-form-state.js';
import { reviewService } from '../services/review-service.js';
import { createFormField } from './form-field.js';
import '../styles/components/review-form.css';

let counter = 0;

function newKey() {
  return globalThis.crypto.randomUUID();
}

function createStarPicker(initial) {
  counter += 1;
  const name = `sf-review-rating-${counter}`;
  let value = Number.isInteger(initial) && initial >= 1 && initial <= 5 ? initial : 0;
  const labels = [];
  const error = h('p', { class: 'c-field__error', role: 'alert' });
  error.hidden = true;

  function paint() {
    labels.forEach((label, index) => label.classList.toggle('is-on', index < value));
  }

  const stars = [1, 2, 3, 4, 5].map((n) => {
    const id = `${name}-${n}`;
    const input = h('input', {
      type: 'radio',
      class: 'c-sr-only c-review-form__radio',
      name,
      id,
      value: String(n),
      checked: n === value,
      onChange: () => {
        value = n;
        paint();
        setError(null);
      },
    });
    const label = h('label', { class: 'c-review-form__star', for: id }, [
      h('span', { 'aria-hidden': 'true' }, '\u2605'),
      h('span', { class: 'c-sr-only' }, `${n} ${n === 1 ? 'star' : 'stars'}`),
    ]);
    labels.push(label);
    return h('span', { class: 'c-review-form__star-item' }, [input, label]);
  });
  paint();

  function setError(message) {
    const has = typeof message === 'string' && message !== '';
    error.textContent = has ? message : '';
    error.hidden = !has;
  }

  const el = h('fieldset', { class: 'c-review-form__rating' }, [
    h('legend', { class: 'c-review-form__legend' }, ['Your rating', h('span', { class: 'c-field__required', 'aria-hidden': 'true' }, ' *')]),
    h('div', { class: 'c-review-form__stars' }, stars),
    error,
  ]);
  return { el, getValue: () => value, setError };
}

export function createReviewForm({ productId, productName = '', existing = null, onDone, onCancel } = {}) {
  const editing = Boolean(existing);
  const root = h('div', { class: 'c-review-form' });

  const intro = h(
    'p',
    { class: 'c-review-form__intro' },
    `${productName ? `${productName}. ` : ''}Only customers who received this product can review it. Your review appears after moderation.`,
  );
  const picker = createStarPicker(existing?.rating);
  const title = createFormField({ label: 'Title (optional)', name: 'review-title', value: existing?.title ?? '', maxlength: TITLE_MAX });
  const text = createFormField({
    label: 'Your review',
    name: 'review-text',
    as: 'textarea',
    rows: 6,
    value: existing?.body ?? '',
    required: true,
    maxlength: TEXT_MAX,
    hint: 'What did you like, and how did it fit?',
    onInput: (value) => {
      counter_el.textContent = textCounter(value);
    },
  });
  const counter_el = h('p', { class: 'c-review-form__counter', 'aria-hidden': 'true' }, textCounter(existing?.body ?? ''));
  const formError = h('p', { class: 'c-field__error', role: 'alert' });
  formError.hidden = true;

  const submit = h('button', { type: 'submit', class: 'c-button c-button--primary' }, editing ? 'Save changes' : 'Submit review');
  const actions = h('div', { class: 'c-review-form__actions' }, [submit]);
  if (typeof onCancel === 'function') {
    actions.prepend(h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: () => onCancel() }, 'Cancel'));
  }

  const form = h('form', { class: 'c-review-form__form', novalidate: true }, [picker.el, title.el, text.el, counter_el, formError, actions]);

  function showFormError(message) {
    formError.textContent = message || '';
    formError.hidden = !message;
  }

  function showDone(message) {
    const close = h('button', { type: 'button', class: 'c-button c-button--primary', onClick: () => onDone?.(message) }, 'Close');
    root.replaceChildren(h('p', { class: 'c-review-form__done', role: 'status' }, message), h('div', { class: 'c-review-form__actions' }, [close]));
    close.focus();
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showFormError('');
    const result = validateReview({ rating: picker.getValue(), title: title.getValue(), text: text.getValue() });
    picker.setError(result.errors.rating ?? null);
    title.setError(result.errors.title ?? null);
    text.setError(result.errors.text ?? null);
    if (!result.ok) return;

    submit.disabled = true;
    submit.textContent = 'Sending...';
    try {
      const input = { productId, rating: result.clean.rating, title: result.clean.title, body: result.clean.text };
      const send = editing ? reviewService.edit : reviewService.submit;
      await send(input, newKey());
      showDone(REVIEW_PENDING_MESSAGE);
    } catch (error) {
      showFormError(userMessage(error));
      submit.disabled = false;
      submit.textContent = editing ? 'Save changes' : 'Submit review';
    }
  });

  root.append(intro, form);
  return { el: root };
}

// END OF FILE
