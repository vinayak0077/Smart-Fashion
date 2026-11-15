// @path: src/components/return-flow.js
/**
 * return-flow.js (PLAN_P6 029): the 4-step return request shown inside the order page (items -> reason -> photos -> review).
 * Exports createReturnFlow({ order, formatMoney, onDone, reasons?, uploadEvidence? }) -> { el }. onDone(message) is called after a successful request.
 *  - All step rules come from pages/lib/return-flow-state.js; the server (submit-return) decides again.
 *  - Photos: the step only offers a picker when an uploadEvidence(files) => Promise<string[]> function is passed in.
 *    Without it the step says so and the customer continues without photos (DECISIONS_LOG P6-13).
 *  - One idempotency key per flow: pressing Submit twice, or retrying after a network error, never makes two requests.
 */
import { h } from '../core/dom.js';
import { announce } from '../core/a11y.js';
import { toast } from './toast.js';
import { createFormField } from './form-field.js';
import { returnService } from '../services/return-service.js';
import {
  RETURN_STEPS,
  COMMENT_MAX,
  PHOTO_RULES,
  createReturnFlow as createState,
  setQuantity,
  setReason,
  setComment,
  setPhotos,
  validateStep,
  goNext,
  goBack,
  buildSubmission,
} from '../pages/lib/return-flow-state.js';
import '../styles/components/basics.css';
import '../styles/components/return-flow.css';

/** Used when the owner has not provided a list (see P6-13). */
export const DEFAULT_RETURN_REASONS = Object.freeze([
  { key: 'wrong_size', label: 'Wrong size or fit' },
  { key: 'defective', label: 'Damaged or defective' },
  { key: 'not_as_described', label: 'Not as described or pictured' },
  { key: 'wrong_item', label: 'Received the wrong item' },
  { key: 'changed_mind', label: 'Changed my mind' },
  { key: 'other', label: 'Other' },
]);

const STEP_TITLES = Object.freeze({ items: 'Choose items', reason: 'Reason', photos: 'Photos', review: 'Review' });

function itemLabel(item) {
  const extra = [item.color, item.size].filter(Boolean).join(' / ');
  return extra ? `${item.name || 'Item'} (${extra})` : item.name || 'Item';
}

/**
 * @param {{ order: { id: string, items?: Array<object> }, formatMoney?: Function, onDone?: (message: string) => void,
 *           reasons?: Array<{ key: string, label: string }>, uploadEvidence?: (files: File[]) => Promise<string[]> }} options
 * @returns {{ el: HTMLElement }}
 */
export function createReturnFlow({ order, onDone, reasons, uploadEvidence } = {}) {
  const orderItems = Array.isArray(order?.items) ? order.items : [];
  const labels = new Map(orderItems.map((i) => [i.id, itemLabel(i)]));
  const reasonList = Array.isArray(reasons) && reasons.length > 0 ? reasons : DEFAULT_RETURN_REASONS;
  const lines = orderItems.map((i) => ({ id: i.id, product_name: itemLabel(i), quantity: i.quantity, returned_quantity: i.returned_quantity }));
  const idempotencyKey = crypto.randomUUID();
  const canUpload = typeof uploadEvidence === 'function';

  let state = createState(lines, { reasons: reasonList });
  let busy = false;
  let errors = {};
  let submitError = '';

  const el = h('section', { class: 'c-return-flow', 'aria-label': 'Request a return' });

  function steps() {
    return h(
      'ol',
      { class: 'c-return-flow__steps' },
      RETURN_STEPS.map((key, index) =>
        h(
          'li',
          { class: `c-return-flow__step${key === state.step ? ' is-current' : ''}`, 'aria-current': key === state.step ? 'step' : undefined },
          `${index + 1}. ${STEP_TITLES[key]}`,
        ),
      ),
    );
  }

  function errorLine(message) {
    return message ? h('p', { class: 'c-return-flow__error', role: 'alert' }, message) : null;
  }

  function itemsStep() {
    const rows = state.items.map((item) => {
      const options = [{ value: '0', label: 'Not returning' }];
      for (let n = 1; n <= item.max; n += 1) options.push({ value: String(n), label: n === 1 ? '1 item' : `${n} items` });
      const field = createFormField({
        label: `${labels.get(item.id) || item.name} (bought: ${item.max})`,
        name: `qty-${item.id}`,
        as: 'select',
        options,
        value: String(state.quantities[item.id] || 0),
        onInput: (value) => {
          state = setQuantity(state, item.id, value);
        },
      });
      return field.el;
    });
    return [h('p', {}, 'Choose the items you want to return and how many.'), ...rows, errorLine(errors.items)];
  }

  function reasonStep() {
    const reason = createFormField({
      label: 'Reason for return',
      name: 'return-reason',
      as: 'select',
      required: true,
      value: state.reason,
      options: [{ value: '', label: 'Choose a reason' }, ...state.reasons.map((r) => ({ value: r.key, label: r.label }))],
      onInput: (value) => {
        state = setReason(state, value);
      },
    });
    const comment = createFormField({
      label: 'Anything else we should know? (optional)',
      name: 'return-comment',
      as: 'textarea',
      rows: 4,
      maxlength: COMMENT_MAX,
      value: state.comment,
      hint: `Up to ${COMMENT_MAX} characters.`,
      onInput: (value) => {
        state = setComment(state, value);
      },
    });
    if (errors.reason) reason.setError(errors.reason);
    if (errors.comment) comment.setError(errors.comment);
    return [reason.el, comment.el];
  }

  function photosStep() {
    if (!canUpload) {
      return [h('p', {}, 'Photo upload is not available yet. You can continue without photos. If our team needs pictures, they will email you.')];
    }
    const list = h('ul', { class: 'c-return-flow__files' }, state.photos.map((p) => h('li', {}, p.name || 'Photo')));
    const input = h('input', { type: 'file', accept: PHOTO_RULES.types.join(','), multiple: true, class: 'c-return-flow__file' });
    input.addEventListener('change', () => {
      state = setPhotos(state, Array.from(input.files || []));
      errors = validateStep(state, 'photos').errors;
      draw();
    });
    return [
      h('p', {}, `Optional. Up to ${PHOTO_RULES.maxCount} photos (JPG, PNG or WebP, 5 MB each) of the item.`),
      h('label', { class: 'c-return-flow__label' }, [h('span', {}, 'Add photos'), input]),
      list,
      errorLine(errors.photos),
    ];
  }

  function reviewStep() {
    const picked = state.items.filter((i) => state.quantities[i.id]);
    const reasonLabel = state.reasons.find((r) => r.key === state.reason)?.label || state.reason;
    return [
      h('p', {}, 'Please check your request, then send it.'),
      h(
        'ul',
        { class: 'c-return-flow__summary' },
        picked.map((i) => h('li', {}, `${state.quantities[i.id]} x ${labels.get(i.id) || i.name}`)),
      ),
      h('p', {}, [h('strong', {}, 'Reason: '), reasonLabel]),
      state.comment.trim() ? h('p', {}, [h('strong', {}, 'Your note: '), state.comment.trim()]) : null,
      state.photos.length ? h('p', {}, `${state.photos.length} photo(s) attached.`) : null,
      errorLine(errors.items || errors.reason || errors.comment || errors.photos),
    ];
  }

  async function submit() {
    if (busy) return;
    const submission = buildSubmission(state);
    if (!submission) {
      errors = validateStep(state, 'review').errors;
      draw();
      return;
    }
    busy = true;
    submitError = '';
    draw();
    try {
      const evidencePaths = canUpload && state.photos.length ? await uploadEvidence(state.photos) : undefined;
      await returnService.submitRequest({ orderId: order.id, ...submission, evidencePaths }, idempotencyKey);
      const message = 'We received your return request. Our team will review it and email you.';
      announce(message);
      onDone?.(message);
    } catch (error) {
      busy = false;
      submitError = error?.message || 'We could not send your request. Please try again.';
      toast.fromError(error);
      draw();
    }
  }

  function draw() {
    if (state.items.length === 0) {
      el.replaceChildren(h('p', {}, 'No items in this order can be returned.'));
      return;
    }
    const heading = h('h3', { class: 'c-return-flow__title', tabindex: '-1' }, `Step ${RETURN_STEPS.indexOf(state.step) + 1} of ${RETURN_STEPS.length}: ${STEP_TITLES[state.step]}`);
    const body = { items: itemsStep, reason: reasonStep, photos: photosStep, review: reviewStep }[state.step]();

    const buttons = [];
    if (state.step !== 'items') {
      const back = h('button', { type: 'button', class: 'c-button c-button--secondary', disabled: busy || undefined }, 'Back');
      back.addEventListener('click', () => {
        state = goBack(state);
        errors = {};
        draw();
        focusTitle();
      });
      buttons.push(back);
    }
    if (state.step === 'review') {
      const send = h('button', { type: 'button', class: 'c-button c-button--primary', disabled: busy || undefined }, busy ? 'Sending...' : 'Send return request');
      send.addEventListener('click', submit);
      buttons.push(send);
    } else {
      const next = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Continue');
      next.addEventListener('click', () => {
        const result = goNext(state);
        state = result.state;
        errors = result.errors;
        draw();
        focusTitle();
      });
      buttons.push(next);
    }

    el.replaceChildren(steps(), heading, h('div', { class: 'c-return-flow__body' }, body), errorLine(submitError), h('div', { class: 'c-return-flow__buttons' }, buttons));
  }

  function focusTitle() {
    el.querySelector('.c-return-flow__title')?.focus();
  }

  draw();
  return { el };
}

// END OF FILE
