// @path: src/admin/components/customer-actions.js
/**
 * Customer actions (PLAN_P8-F 014): edit name and phone, change the account status, add a staff note for ONE customer.
 * Only people with customers.manage get the forms (canManage). The database and the Edge Function check again.
 * Staff may never edit the email. Restricting or disabling needs a written reason. Staff accounts are managed on the Staff page.
 * onChanged() is called after any successful change so the page can reload the customer.
 */
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { adminCustomerService } from '../../services/admin-customer-service.js';
import {
  accountStatusLabel,
  allowedNextStatuses,
  NAME_MAX,
  needsReason,
  NOTE_MAX,
  validateNote,
  validateProfileEdit,
} from '../lib/customer-model.js';
import { confirmAction } from './confirm-dialog.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/customers.css';

const BUTTON_LABELS = {
  active: 'Re-activate account',
  restricted: 'Restrict account',
  disabled: 'Disable account',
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
 * @param {{ data: object, canManage: boolean, onChanged: () => Promise<void>|void }} options
 * @returns {{ el: HTMLElement, update: (data: object) => void }}
 */
export function createCustomerActions({ data, canManage, onChanged }) {
  let current = data;
  const el = h('section', { class: 'a-orders__panel', 'aria-labelledby': 'a-customer-actions-title' });

  async function changed(text) {
    toast.success(text);
    await onChanged?.();
  }

  // ---------- profile ----------
  function profileBlock() {
    const customer = current.customer;
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Edit details')]);
    if (!canManage) {
      block.append(h('p', { class: 'a-orders__hint' }, 'You can view customers but not change them.'));
      return block;
    }
    if (customer.anonymized_at) {
      block.append(h('p', { class: 'a-orders__hint' }, 'This account was anonymised. Its details cannot be edited.'));
      return block;
    }
    const name = createFormField({ label: 'Name', name: 'customer-name', required: true, maxlength: NAME_MAX, value: customer.name || '' });
    const phone = createFormField({ label: 'Phone (optional)', name: 'customer-phone', type: 'tel', inputmode: 'tel', maxlength: 20, value: customer.phone || '' });
    const message = messageEl();
    const save = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Save details');
    save.addEventListener('click', async () => {
      const check = validateProfileEdit({ name: name.getValue(), phone: phone.getValue() });
      if (!check.ok) {
        showMessage(message, check.errors[0]);
        return;
      }
      showMessage(message, '');
      save.disabled = true;
      try {
        const result = await adminCustomerService.updateProfile({ customerId: customer.id, name: check.value.name, phone: check.value.phone });
        await changed(result?.changed === false ? 'Nothing was changed.' : 'Details saved.');
      } catch (error) {
        showMessage(message, firstError(error));
        if (!firstError(error)) toast.fromError(error);
      }
      save.disabled = false;
    });
    block.append(
      h('p', { class: 'a-orders__hint' }, 'The email address cannot be changed here.'),
      h('div', { class: 'a-orders__form' }, [name.el, phone.el, message, save]),
    );
    return block;
  }

  // ---------- status ----------
  function statusBlock() {
    const customer = current.customer;
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Account status')]);
    block.append(h('p', { class: 'a-orders__hint' }, `This account is ${accountStatusLabel(customer.account_status).toLowerCase()}.`));
    if (!canManage) {
      block.append(h('p', { class: 'a-orders__hint' }, 'You cannot change the status.'));
      return block;
    }
    if (customer.is_staff) {
      block.append(h('p', { class: 'a-orders__hint' }, 'This person is also a staff member. Staff access is managed on the Staff page, so the status cannot be changed here.'));
      return block;
    }
    const targets = allowedNextStatuses(customer);
    block.append(
      h('p', { class: 'a-orders__hint' }, 'Disabled blocks the customer from signing in (someone already signed in keeps their session until it expires). Restricted is a marker for staff only: it does not yet stop signing in or ordering.'),
    );
    const buttons = h('div', { class: 'a-orders__buttons' });
    for (const to of targets) {
      const bad = needsReason(to);
      const label = BUTTON_LABELS[to] || accountStatusLabel(to);
      const button = h('button', { type: 'button', class: `c-button ${to === 'disabled' ? 'c-button--danger' : bad ? 'c-button--secondary' : 'c-button--primary'}` }, label);
      button.addEventListener('click', () => {
        confirmAction({
          title: label,
          message: `Change this account to "${accountStatusLabel(to)}"?`,
          confirmLabel: label,
          danger: to === 'disabled',
          requireReason: bad,
          reasonLabel: 'Reason',
          reasonHint: 'Saved in the history for staff. The customer does not see this text.',
          onConfirm: (reason) => adminCustomerService.changeStatus({ customerId: customer.id, toStatus: to, reason, customer }),
        }).then(async (result) => {
          if (result.confirmed) await changed(`Account is now ${accountStatusLabel(to).toLowerCase()}.`);
        });
      });
      buttons.append(button);
    }
    block.append(buttons);
    return block;
  }

  // ---------- note ----------
  function noteBlock() {
    const block = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Staff note')]);
    if (!canManage) {
      block.append(h('p', { class: 'a-orders__hint' }, 'You cannot add notes.'));
      return block;
    }
    const note = createFormField({ label: 'Note (only staff can see it)', name: 'customer-note', as: 'textarea', rows: 3, maxlength: NOTE_MAX, required: true });
    const message = messageEl();
    const add = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Add note');
    add.addEventListener('click', async () => {
      const check = validateNote(note.getValue());
      if (!check.ok) {
        showMessage(message, check.errors[0]);
        return;
      }
      showMessage(message, '');
      add.disabled = true;
      try {
        await adminCustomerService.addNote(current.customer.id, check.value);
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
    el.replaceChildren(h('h2', { class: 'a-orders__heading', id: 'a-customer-actions-title' }, 'Actions'), statusBlock(), profileBlock(), noteBlock());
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
