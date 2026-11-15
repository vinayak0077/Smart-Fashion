// @path: src/admin/components/return-actions.js
/**
 * Return actions (PLAN_P8-E 014): review buttons, "item received", the refund form and the staff note form for ONE request.
 * Only the moves the model allows are shown; the database checks them again. There is NO button that sets
 * "refund processing" or "refunded": a refund is made only by the create-refund function, after the payment provider answers.
 * Refund safety: one idempotency key per attempt. After a NETWORK error the SAME key is sent again, so money cannot move twice.
 * Online (paid by Razorpay) orders only; cash on delivery refunds belong to the Payments module.
 * onChanged() is called after any successful change so the page can reload the request.
 */
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { adminReturnService } from '../../services/admin-return-service.js';
import {
  allowedNextStatuses,
  canReceiveItem,
  canStartRefund,
  NOTE_MAX,
  REASON_MAX,
  returnStatusLabel,
  validateNote,
  validateRefund,
} from '../lib/return-model.js';
import { rupees } from '../lib/returns-csv.js';
import { confirmAction } from './confirm-dialog.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/returns.css';

const BUTTON_LABELS = {
  under_review: 'Start review',
  approved: 'Approve',
  rejected: 'Reject',
  closed: 'Close request',
};

const CONDITIONS = [
  { value: 'unopened', label: 'Unopened (back in stock)' },
  { value: 'good', label: 'Good (back in stock)' },
  { value: 'damaged', label: 'Damaged (not restocked)' },
  { value: 'not_as_described', label: 'Not as described (not restocked)' },
];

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

function newKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `r-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** Items total the customer asked for, in paise. */
function itemsTotalMinor(items) {
  let sum = 0;
  for (const i of items || []) {
    const n = Number(i.unit_price_minor) * Number(i.quantity);
    if (Number.isSafeInteger(n) && n > 0) sum += n;
  }
  return sum;
}

/**
 * @param {{ data: object, canReturns: boolean, canRefunds: boolean, onChanged: () => Promise<void>|void }} options
 * @returns {{ el: HTMLElement, update: (data: object) => void }}
 */
export function createReturnActions({ data, canReturns, canRefunds, onChanged }) {
  let current = data;
  let refundKey = newKey();
  const el = h('section', { class: 'a-orders__panel', 'aria-labelledby': 'a-return-actions-title' });

  async function changed(text) {
    toast.success(text);
    await onChanged?.();
  }

  // ---------- review steps ----------
  function statusBlock() {
    const request = current.request;
    const targets = allowedNextStatuses(request).filter((s) => s !== 'item_received');
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Review')]);
    if (!canReturns) {
      block.append(h('p', { class: 'a-orders__hint' }, 'You can view returns but not change them.'));
      return block;
    }
    if (request.status === 'refund_processing') {
      block.append(h('p', { class: 'a-orders__hint' }, 'A refund is in progress. The request cannot be moved until the refund finishes or is cancelled.'));
      return block;
    }
    if (targets.length === 0) {
      block.append(h('p', { class: 'a-orders__hint' }, `This request is ${returnStatusLabel(request.status).toLowerCase()}. No review step is available.`));
      return block;
    }
    if (request.request_type === 'cancellation' && targets.includes('approved')) {
      block.append(h('p', { class: 'a-orders__hint' }, 'Approving a cancellation request does not cancel the order. Cancel the order on its own page if it should be cancelled.'));
    }
    const buttons = h('div', { class: 'a-orders__buttons' });
    for (const to of targets) {
      const reject = to === 'rejected';
      const label = BUTTON_LABELS[to] || returnStatusLabel(to);
      const button = h('button', { type: 'button', class: `c-button ${reject ? 'c-button--danger' : 'c-button--primary'}` }, label);
      button.addEventListener('click', () => {
        confirmAction({
          title: label,
          message: reject
            ? `Reject this request for order ${current.order.order_number}? The customer is emailed that it was rejected.`
            : `Move this request for order ${current.order.order_number} to "${returnStatusLabel(to)}"?`,
          confirmLabel: label,
          danger: reject,
          requireReason: reject,
          reasonLabel: 'Reason for rejecting',
          reasonHint: 'Saved in the history for staff. The customer does not see this text.',
          onConfirm: (reason) => adminReturnService.changeStatus({ returnId: request.id, toStatus: to, reason, request }),
        }).then(async (result) => {
          if (result.confirmed) await changed(`Request is now ${returnStatusLabel(to).toLowerCase()}.`);
        });
      });
      buttons.append(button);
    }
    block.append(buttons);
    return block;
  }

  // ---------- item received ----------
  function receivedBlock() {
    const request = current.request;
    if (!canReceiveItem(request)) return null;
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Item received')]);
    if (!canReturns) {
      block.append(h('p', { class: 'a-orders__hint' }, 'You cannot mark items as received.'));
      return block;
    }
    block.append(h('p', { class: 'a-orders__hint' }, 'Check every returned item and choose its condition. Unopened and good items go back into stock once. Damaged items do not.'));
    const selects = [];
    const rows = (current.items || []).map((item) => {
      const select = h(
        'select',
        { class: 'a-returns__select', 'aria-label': `Condition of ${item.product_name} ${item.size} ${item.color}` },
        CONDITIONS.map((c) => h('option', { value: c.value }, c.label)),
      );
      select.value = 'good';
      selects.push({ id: item.id, select });
      return h('div', { class: 'a-returns__receive-row' }, [
        h('span', { class: 'a-returns__receive-name' }, `${item.product_name} (${item.size} / ${item.color}) × ${item.quantity}`),
        select,
      ]);
    });
    const message = messageEl();
    const save = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Mark items as received');
    save.addEventListener('click', () => {
      showMessage(message, '');
      confirmAction({
        title: 'Mark items as received',
        message: `Confirm the condition of every item for order ${current.order.order_number}? Stock is added back once for unopened and good items. This cannot be undone.`,
        confirmLabel: 'Mark as received',
        onConfirm: () =>
          adminReturnService.markReceived({
            returnId: request.id,
            items: selects.map((s) => ({ returnItemId: s.id, condition: s.select.value })),
          }),
      }).then(async (result) => {
        if (result.confirmed) await changed('Items marked as received.');
      });
    });
    block.append(h('div', { class: 'a-orders__form' }, [h('div', { class: 'a-returns__receive' }, rows), message, save]));
    return block;
  }

  // ---------- refund ----------
  function refundBlock() {
    const { request, order } = current;
    const refundable = Number(current.refundable_minor) || 0;
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Refund')]);
    if (!canRefunds) {
      block.append(h('p', { class: 'a-orders__hint' }, 'You do not have permission to refund.'));
      return block;
    }
    if (order.payment_method === 'cod') {
      block.append(h('p', { class: 'a-orders__hint' }, 'This was a cash on delivery order. Refunds for it are handled in the Payments area, not here.'));
      return block;
    }
    if (order.payment_status !== 'paid' && order.payment_status !== 'partially_refunded') {
      block.append(h('p', { class: 'a-orders__hint' }, 'This order has no verified payment, so there is nothing to refund.'));
      return block;
    }
    const retrying = request.status === 'refund_processing' && refundable > 0;
    if (!canStartRefund(request, refundable) && !retrying) {
      block.append(
        h(
          'p',
          { class: 'a-orders__hint' },
          refundable <= 0
            ? 'Nothing is left to refund on this order.'
            : `A refund can be made once the request is approved${request.request_type === 'return' ? ' or the item is received' : ''}. It is ${returnStatusLabel(request.status).toLowerCase()} now.`,
        ),
      );
      return block;
    }
    if (retrying) {
      block.append(h('p', { class: 'a-returns__notice', role: 'status' }, 'A refund was started but the answer did not arrive. Press the button again to resend it safely: the same reference is used, so the customer cannot be refunded twice.'));
    }
    const defaultMinor = Math.min(itemsTotalMinor(current.items) || refundable, refundable);
    const amount = createFormField({
      label: 'Amount to refund (INR)',
      name: 'refund-amount',
      required: true,
      inputmode: 'decimal',
      maxlength: 12,
      value: rupees(defaultMinor),
      hint: `At most ${rupees(refundable)} can still be refunded.`,
    });
    const reason = createFormField({ label: 'Reason', name: 'refund-reason', as: 'textarea', rows: 2, required: true, maxlength: REASON_MAX, hint: 'Saved in the history for staff.' });
    const message = messageEl();
    const result = h('p', { class: 'a-returns__result', role: 'status' });
    result.hidden = true;
    const send = h('button', { type: 'button', class: 'c-button c-button--primary' }, retrying ? 'Resend refund' : 'Refund customer');
    send.addEventListener('click', () => {
      const input = { amountText: amount.getValue(), reason: reason.getValue() };
      const check = validateRefund(input, refundable);
      if (!check.valid) {
        showMessage(message, Object.values(check.errors)[0]);
        return;
      }
      showMessage(message, '');
      result.hidden = true;
      const key = refundKey;
      let outcome = null;
      send.disabled = true;
      confirmAction({
        title: 'Refund customer',
        message: `Refund ₹${rupees(check.value.amount_minor)} for order ${order.order_number} through the payment provider? Money cannot be taken back once it is sent.`,
        confirmLabel: 'Refund now',
        danger: true,
        onConfirm: async () => {
          try {
            outcome = await adminReturnService.startRefund({
              returnId: request.id,
              amountText: input.amountText,
              reason: input.reason,
              idempotencyKey: key,
              refundableMinor: refundable,
            });
          } catch (error) {
            // After a NETWORK error nothing is known: keep the SAME key so a resend cannot refund twice.
            if (error?.code !== 'NETWORK') refundKey = newKey();
            throw error;
          }
        },
      })
        .then(async (answer) => {
          if (!answer.confirmed || !outcome) return;
          refundKey = newKey();
          if (outcome.status === 'processed') toast.success(outcome.replay ? 'This refund was already processed.' : 'Refund processed.');
          else toast.success('The refund was sent but is not finished yet. Check this page again later.');
          await onChanged?.();
        })
        .finally(() => {
          send.disabled = false;
        });
    });
    block.append(h('div', { class: 'a-orders__form' }, [amount.el, reason.el, message, result, send]));
    return block;
  }

  // ---------- note ----------
  function noteBlock() {
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Staff note')]);
    if (!canReturns) {
      block.append(h('p', { class: 'a-orders__hint' }, 'You cannot add notes.'));
      return block;
    }
    const note = createFormField({ label: 'Note (only staff can see it)', name: 'return-note', as: 'textarea', rows: 3, maxlength: NOTE_MAX, required: true });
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
        await adminReturnService.addNote(current.request.id, text);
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
    el.replaceChildren(
      h('h2', { class: 'a-orders__heading', id: 'a-return-actions-title' }, 'Actions'),
      statusBlock(),
      ...[receivedBlock()].filter(Boolean),
      refundBlock(),
      noteBlock(),
    );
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
