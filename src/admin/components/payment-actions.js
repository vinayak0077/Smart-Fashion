// @path: src/admin/components/payment-actions.js
/**
 * Payment actions (PLAN_P8_payments 012): reconcile a Cash on Delivery payment (cash collected / not collected) and add a private
 * staff note. Online payments cannot be changed by hand: they are confirmed by the payment provider, so only the note shows for them.
 * createPaymentActions({ payment, order, onChanged }) -> { el }
 *   payment = the payment from adminPaymentService.get() (needs id, provider, status, version). order = its order (order_status).
 * The browser only checks the note and the reference (payment-model.js). The database checks payments.reconcile, the version and
 * the rules again (cash can be marked collected only after the order was shipped) and writes the audit trail.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminPaymentService } from '../../services/admin-payment-service.js';
import { canReconcile, NOTE_MAX, NOTE_MIN, REFERENCE_MAX } from '../lib/payment-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/payments.css';

const SHIPPED = new Set(['shipped', 'delivered']);

function field({ id, label, hint, maxlength, multiline }) {
  const control = multiline
    ? h('textarea', { id, class: 'a-payments__textarea', rows: '3', maxlength: String(maxlength) })
    : h('input', { id, class: 'a-payments__input', type: 'text', maxlength: String(maxlength), autocomplete: 'off' });
  const error = h('p', { class: 'a-payments__error', role: 'alert' });
  error.hidden = true;
  return {
    el: h('div', { class: 'a-payments__field' }, [
      h('label', { for: id, class: 'a-payments__label' }, label),
      hint ? h('p', { class: 'a-payments__hint' }, hint) : null,
      control,
      error,
    ]),
    control,
    setError(message) {
      error.textContent = message || '';
      error.hidden = !message;
    },
  };
}

/** @param {{ payment: object, order?: object|null, onChanged?: (result: object) => void }} options */
export function createPaymentActions({ payment, order = null, onChanged } = {}) {
  const version = Number.isInteger(payment?.version) ? payment.version : null;
  const root = h('div', { class: 'a-payments__actions' });
  const message = h('p', { class: 'a-orders__message', role: 'alert' });
  message.hidden = true;

  function showMessage(text) {
    message.textContent = text || '';
    message.hidden = !text;
  }

  function setBusy(busy) {
    root.querySelectorAll('button, textarea, input').forEach((node) => {
      node.disabled = busy;
    });
  }

  function reconcileBox() {
    const box = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Cash on Delivery')]);
    if (!payment || payment.provider !== 'cod') {
      box.append(h('p', { class: 'a-orders__hint' }, 'Online payments are confirmed by the payment provider (Razorpay). Staff cannot change their status by hand. You can add a private note below.'));
      return box;
    }
    if (!canReconcile({ ...payment, status: payment.status === 'created' ? 'pending' : payment.status })) {
      box.append(h('p', { class: 'a-orders__hint' }, 'This Cash on Delivery payment was already reconciled.'));
      return box;
    }
    const shipped = SHIPPED.has(order?.order_status);
    if (!shipped) box.append(h('p', { class: 'a-orders__hint' }, 'Cash can be marked as collected only after the order has been shipped.'));

    const note = field({ id: 'payment-reconcile-note', label: 'Note (required)', hint: `${NOTE_MIN} to ${NOTE_MAX} characters. It is saved in the order history.`, maxlength: NOTE_MAX, multiline: true });
    const ref = field({ id: 'payment-reconcile-ref', label: 'Reference (optional)', hint: 'For example the courier receipt number. Never type card details.', maxlength: REFERENCE_MAX });
    const confirm = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Confirm');
    const back = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Cancel');
    const panel = h('div', { class: 'a-payments__panel' }, [note.el, ref.el, h('div', { class: 'a-payments__row' }, [confirm, back])]);
    panel.hidden = true;
    let chosen = null;

    const collected = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Mark cash collected');
    collected.disabled = !shipped;
    const notCollected = h('button', { type: 'button', class: 'c-button c-button--danger' }, 'Mark not collected');
    for (const [button, outcome, text] of [[collected, 'collected', 'Confirm: cash collected'], [notCollected, 'not_collected', 'Confirm: not collected']]) {
      button.addEventListener('click', () => {
        chosen = outcome;
        showMessage('');
        note.setError('');
        ref.setError('');
        confirm.textContent = text;
        panel.hidden = false;
        note.control.focus();
      });
    }
    back.addEventListener('click', () => {
      chosen = null;
      panel.hidden = true;
    });
    confirm.addEventListener('click', async () => {
      if (!chosen) return;
      showMessage('');
      note.setError('');
      ref.setError('');
      setBusy(true);
      try {
        const result = await adminPaymentService.reconcile({
          id: payment.id,
          outcome: chosen,
          form: { note: note.control.value, reference: ref.control.value },
          expectedVersion: version,
        });
        toast.success(chosen === 'collected' ? 'Cash marked as collected.' : 'Cash marked as not collected.');
        if (typeof onChanged === 'function') onChanged(result);
      } catch (error) {
        const errors = error?.details?.errors || {};
        if (errors.note) note.setError(errors.note);
        if (errors.reference) ref.setError(errors.reference);
        if (!errors.note && !errors.reference) showMessage(userMessage(error));
        setBusy(false);
        collected.disabled = !shipped;
      }
    });
    box.append(h('div', { class: 'a-payments__buttons' }, [collected, notCollected]), panel);
    return box;
  }

  function noteBox() {
    const note = field({ id: 'payment-note', label: 'Private staff note', hint: 'Use this to investigate a payment. Customers never see it and the payment status does not change.', maxlength: NOTE_MAX, multiline: true });
    const ref = field({ id: 'payment-note-ref', label: 'Reference (optional)', hint: 'For example a support ticket number.', maxlength: REFERENCE_MAX });
    const save = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Save note');
    save.addEventListener('click', async () => {
      showMessage('');
      note.setError('');
      ref.setError('');
      setBusy(true);
      try {
        const result = await adminPaymentService.addNote({ id: payment.id, form: { note: note.control.value, reference: ref.control.value } });
        toast.success('Note saved.');
        if (typeof onChanged === 'function') onChanged(result);
      } catch (error) {
        const errors = error?.details?.errors || {};
        if (errors.note) note.setError(errors.note);
        if (errors.reference) ref.setError(errors.reference);
        if (!errors.note && !errors.reference) showMessage(userMessage(error));
        setBusy(false);
      }
    });
    return h('div', { class: 'a-orders__block' }, [note.el, ref.el, h('div', { class: 'a-payments__row' }, [save])]);
  }

  root.append(message, reconcileBox(), noteBox());
  return { el: root };
}

// END OF FILE
