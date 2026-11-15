// @path: src/admin/components/support-actions.js
/**
 * Support actions (PLAN_P8_support 015): assign, change priority, change status, add a private note and reply to the customer
 * for ONE request. Only people with support.manage get the forms (canManage). The database and the Edge Function check again.
 * A reply is never called "sent" unless the service says the email was queued; when email is not set up the message says so plainly.
 * Buttons are switched off while a request runs, so a double click cannot send two replies.
 * onChanged() is called after any successful change so the page can reload the request.
 */
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { adminSupportService } from '../../services/admin-support-service.js';
import {
  allowedNextStatuses,
  NOTE_MAX,
  priorityLabel,
  REPLY_MAX,
  supportStatusLabel,
  SUPPORT_PRIORITIES,
  validateNote,
  validateReply,
} from '../lib/support-model.js';
import { confirmAction } from './confirm-dialog.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/requests.css';

const STATUS_BUTTONS = {
  pending_customer: 'Mark as waiting for customer',
  pending_staff: 'Mark as waiting for staff',
  resolved: 'Mark as resolved',
  closed: 'Close request',
  open: 'Re-open request',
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

function selectField(id, label, options, value) {
  const select = h('select', { id, class: 'a-requests__select' }, options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  select.value = value;
  return { select, el: h('div', { class: 'a-requests__field' }, [h('label', { for: id, class: 'a-requests__label' }, label), select]) };
}

/**
 * @param {{ data: { request: object, assignees: object[] }, canManage: boolean, onChanged: () => Promise<void>|void }} options
 * @returns {{ el: HTMLElement, update: (data: object) => void }}
 */
export function createSupportActions({ data, canManage, onChanged }) {
  let current = data;
  const el = h('section', { class: 'a-orders__panel', 'aria-labelledby': 'a-request-actions-title' });

  async function changed(text) {
    toast.success(text);
    await onChanged?.();
  }

  function guard(block) {
    block.append(h('p', { class: 'a-orders__hint' }, 'You can view requests but not change them.'));
    return block;
  }

  // ---------- assign ----------
  function assignBlock() {
    const request = current.request;
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Assign')]);
    if (!canManage) return guard(block);
    const staff = Array.isArray(current.assignees) ? current.assignees : [];
    const options = [{ value: '', label: 'Not assigned' }].concat(
      staff.map((s) => ({ value: String(s.id ?? s.staff_id ?? s.user_id ?? ''), label: String(s.name || s.display_name || s.email || 'Staff member') })),
    );
    const field = selectField('a-request-assignee', 'Assigned to', options, request.assigned_to || '');
    const message = messageEl();
    const save = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Save assignee');
    save.addEventListener('click', async () => {
      showMessage(message, '');
      if ((request.assigned_to || '') === field.select.value) {
        showMessage(message, 'The assignee is already set to that.');
        return;
      }
      save.disabled = true;
      try {
        await adminSupportService.assign({ requestId: request.id, assigneeId: field.select.value });
        await changed('Assignee saved.');
      } catch (error) {
        showMessage(message, firstError(error));
        if (!firstError(error)) toast.fromError(error);
      }
      save.disabled = false;
    });
    block.append(h('div', { class: 'a-orders__form' }, [field.el, message, save]));
    return block;
  }

  // ---------- priority ----------
  function priorityBlock() {
    const request = current.request;
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Priority')]);
    if (!canManage) return guard(block);
    const field = selectField('a-request-priority', 'Priority', SUPPORT_PRIORITIES.map((p) => ({ value: p, label: priorityLabel(p) })), request.priority || 'normal');
    const message = messageEl();
    const save = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Save priority');
    save.addEventListener('click', async () => {
      showMessage(message, '');
      save.disabled = true;
      try {
        await adminSupportService.setPriority({ requestId: request.id, priority: field.select.value, request });
        await changed('Priority saved.');
      } catch (error) {
        showMessage(message, firstError(error));
        if (!firstError(error)) toast.fromError(error);
      }
      save.disabled = false;
    });
    block.append(h('div', { class: 'a-orders__form' }, [field.el, message, save]));
    return block;
  }

  // ---------- status ----------
  function statusBlock() {
    const request = current.request;
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Status')]);
    block.append(h('p', { class: 'a-orders__hint' }, `This request is: ${supportStatusLabel(request.status).toLowerCase()}. Sending a reply moves it to "waiting for customer" by itself.`));
    if (!canManage) return guard(block);
    const targets = allowedNextStatuses(request);
    if (targets.length === 0) {
      block.append(h('p', { class: 'a-orders__hint' }, 'No status change is possible from here.'));
      return block;
    }
    const buttons = h('div', { class: 'a-orders__buttons' });
    for (const to of targets) {
      const label = STATUS_BUTTONS[to] || supportStatusLabel(to);
      const button = h('button', { type: 'button', class: `c-button ${to === 'closed' ? 'c-button--danger' : 'c-button--secondary'}` }, label);
      button.addEventListener('click', () => {
        confirmAction({
          title: label,
          message: `Change this request to "${supportStatusLabel(to)}"?`,
          confirmLabel: label,
          danger: to === 'closed',
          onConfirm: () => adminSupportService.changeStatus({ requestId: request.id, toStatus: to, request }),
        }).then(async (result) => {
          if (result.confirmed) await changed(`Request is now ${supportStatusLabel(to).toLowerCase()}.`);
        });
      });
      buttons.append(button);
    }
    block.append(buttons);
    return block;
  }

  // ---------- note ----------
  function noteBlock() {
    const request = current.request;
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Private note')]);
    if (!canManage) return guard(block);
    const note = createFormField({ label: 'Note (only staff can see it, never the customer)', name: 'request-note', as: 'textarea', rows: 3, maxlength: NOTE_MAX, required: true });
    const message = messageEl();
    const add = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Add private note');
    add.addEventListener('click', async () => {
      const check = validateNote(note.getValue());
      if (!check.ok) {
        showMessage(message, check.errors[0]);
        return;
      }
      showMessage(message, '');
      add.disabled = true;
      try {
        await adminSupportService.addNote(request.id, check.value);
        await changed('Private note added.');
      } catch (error) {
        showMessage(message, firstError(error));
        if (!firstError(error)) toast.fromError(error);
      }
      add.disabled = false;
    });
    block.append(h('div', { class: 'a-orders__form' }, [note.el, message, add]));
    return block;
  }

  // ---------- reply ----------
  function replyBlock() {
    const request = current.request;
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Reply to the customer')]);
    if (!canManage) return guard(block);
    if (request.status === 'closed') {
      block.append(h('p', { class: 'a-orders__hint' }, 'This request is closed. Re-open it to reply.'));
      return block;
    }
    const reply = createFormField({ label: 'Your reply (the customer will see this)', name: 'request-reply', as: 'textarea', rows: 6, maxlength: REPLY_MAX, required: true });
    const message = messageEl();
    const send = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Send reply');
    send.addEventListener('click', async () => {
      const check = validateReply(reply.getValue());
      if (!check.ok) {
        showMessage(message, check.errors[0]);
        return;
      }
      showMessage(message, '');
      send.disabled = true;
      try {
        const result = await adminSupportService.reply({ requestId: request.id, text: check.value });
        if (result?.email_status === 'queued') await changed('Reply saved. The email is queued and not sent yet.');
        else await changed('Reply saved, but NOT emailed: email is not set up. A signed-in customer can read it in their account.');
      } catch (error) {
        showMessage(message, firstError(error));
        if (!firstError(error)) toast.fromError(error);
      }
      send.disabled = false;
    });
    block.append(h('div', { class: 'a-orders__form' }, [reply.el, message, send]));
    return block;
  }

  function draw() {
    el.replaceChildren(h('h2', { class: 'a-orders__heading', id: 'a-request-actions-title' }, 'Actions'), replyBlock(), statusBlock(), assignBlock(), priorityBlock(), noteBlock());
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
