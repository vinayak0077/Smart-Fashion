// @path: src/admin/components/order-actions.js
/**
 * Order actions (PLAN_P8-D 014): the status buttons, the tracking form and the staff note form for ONE order.
 * Only the moves the model allows are shown; the database checks them again (transition_order). There is no
 * "mark as paid" button anywhere: payment status comes from verified payments only.
 * Cancelling asks for a reason (5 to 500 characters), which goes to the order history and the audit log.
 * onChanged() is called after any successful change so the page can reload the order.
 */
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { adminOrderService } from '../../services/admin-order-service.js';
import { allowedNextStatuses, canEditTracking, NOTE_MAX, orderStatusLabel, validateNote, validateTracking } from '../lib/order-model.js';
import { confirmAction } from './confirm-dialog.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';

const BUTTON_LABELS = {
  confirmed: 'Confirm order',
  processing: 'Start processing',
  packed: 'Mark as packed',
  shipped: 'Mark as shipped',
  delivered: 'Mark as delivered',
  cancelled: 'Cancel order',
};

function messageEl() {
  const el = h('p', { class: 'a-orders__message', role: 'alert' });
  el.hidden = true;
  return el;
}

function showMessage(el, text) {
  el.textContent = text || '';
  el.hidden = !text;
}

function firstError(error) {
  const errors = error?.details?.errors;
  if (errors && typeof errors === 'object') return Object.values(errors)[0] || null;
  return null;
}

/**
 * @param {{ order: object, onChanged: () => Promise<void>|void }} options
 * @returns {{ el: HTMLElement, update: (order: object) => void }}
 */
export function createOrderActions({ order, onChanged }) {
  let current = order;
  const el = h('section', { class: 'a-orders__panel', 'aria-labelledby': 'a-actions-title' });

  async function changed(text) {
    toast.success(text);
    await onChanged?.();
  }

  // ---------- status ----------
  function statusBlock() {
    const targets = allowedNextStatuses(current);
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Move this order')]);
    if (targets.length === 0) {
      block.append(h('p', { class: 'a-orders__hint' }, `This order is ${orderStatusLabel(current.order_status).toLowerCase()}. No further moves are possible.`));
      return block;
    }
    if (current.order_status === 'pending_payment') {
      block.append(h('p', { class: 'a-orders__hint' }, 'This order is waiting for the customer to pay. It is confirmed by itself when the payment is verified. You can only cancel it.'));
    }
    const buttons = h('div', { class: 'a-orders__buttons' });
    for (const to of targets) {
      const cancel = to === 'cancelled';
      const button = h('button', { type: 'button', class: `c-button ${cancel ? 'c-button--danger' : 'c-button--primary'}` }, BUTTON_LABELS[to] || orderStatusLabel(to));
      button.addEventListener('click', () => {
        confirmAction({
          title: BUTTON_LABELS[to] || orderStatusLabel(to),
          message: cancel
            ? `Cancel order ${current.order_number}? Stock is released and the customer is told. This cannot be undone.`
            : `Move order ${current.order_number} to "${orderStatusLabel(to)}"?`,
          confirmLabel: BUTTON_LABELS[to] || 'Confirm',
          danger: cancel,
          requireReason: cancel,
          reasonLabel: 'Reason for cancelling',
          reasonHint: 'Saved in the order history and the activity log.',
          onConfirm: (reason) => adminOrderService.changeStatus({ orderId: current.id, toStatus: to, reason, order: current }),
        }).then(async (result) => {
          if (result.confirmed) await changed(`Order is now ${orderStatusLabel(to).toLowerCase()}.`);
        });
      });
      buttons.append(button);
    }
    block.append(buttons);
    return block;
  }

  // ---------- tracking ----------
  function trackingBlock() {
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Tracking')]);
    if (!canEditTracking(current)) {
      block.append(h('p', { class: 'a-orders__hint' }, 'Tracking can be added once the order is packed.'));
      return block;
    }
    const carrier = createFormField({ label: 'Courier name', name: 'tracking-carrier', required: true, maxlength: 60, value: current.courier_name || '' });
    const number = createFormField({ label: 'Tracking number', name: 'tracking-number', required: true, maxlength: 60, value: current.tracking_number || '' });
    const url = createFormField({ label: 'Tracking link (optional)', name: 'tracking-url', type: 'text', maxlength: 500, value: current.tracking_url || '', hint: 'Must start with https://' });
    const message = messageEl();
    const save = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Save tracking');
    save.addEventListener('click', async () => {
      const input = { carrier: carrier.getValue(), number: number.getValue(), url: url.getValue() };
      const check = validateTracking(input);
      if (!check.valid) {
        showMessage(message, Object.values(check.errors)[0]);
        return;
      }
      showMessage(message, '');
      save.disabled = true;
      try {
        await adminOrderService.setTracking({ orderId: current.id, ...input });
        await changed('Tracking saved.');
      } catch (error) {
        showMessage(message, firstError(error));
        if (!firstError(error)) toast.fromError(error);
      }
      save.disabled = false;
    });
    block.append(h('div', { class: 'a-orders__form' }, [carrier.el, number.el, url.el, message, save]));
    return block;
  }

  // ---------- note ----------
  function noteBlock() {
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Staff note')]);
    const note = createFormField({ label: 'Note (only staff can see it)', name: 'order-note', as: 'textarea', rows: 3, maxlength: NOTE_MAX, required: true });
    const message = messageEl();
    const add = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Add note');
    add.addEventListener('click', async () => {
      const text = note.getValue();
      const check = validateNote(text);
      if (!check.valid) {
        showMessage(message, check.errors.note);
        return;
      }
      showMessage(message, '');
      add.disabled = true;
      try {
        await adminOrderService.addNote(current.id, text);
        await changed('Note added.');
      } catch (error) {
        showMessage(message, firstError(error));
        if (!firstError(error)) toast.fromError(error);
      }
      add.disabled = false;
    });
    block.append(h('div', { class: 'a-orders__form' }, [note.el, message, add]));
    return block;
  }

  function draw() {
    el.replaceChildren(h('h2', { class: 'a-orders__heading', id: 'a-actions-title' }, 'Actions'), statusBlock(), trackingBlock(), noteBlock());
  }

  draw();
  return {
    el,
    update(next) {
      current = next;
      draw();
    },
  };
}

// END OF FILE
