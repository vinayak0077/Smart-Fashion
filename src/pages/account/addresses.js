// @path: src/pages/account/addresses.js
/**
 * account/addresses.js (PLAN_P6 030): the signed-in customer's saved addresses: list, add, edit, delete, set default.
 * Section module loaded by src/pages/account.js for /account/addresses. Exports render({ shell, session, params }).
 *  - Everything goes through addressService (max 20 addresses; removing is a soft delete so old orders stay valid).
 *  - The add / edit form reuses components/address-form.js (the checkout form) without saved addresses and with its
 *    "save to my account" tick hidden, because here everything is saved.
 *  - The server checks every field again.
 */
import { h } from '../../core/dom.js';
import { announce } from '../../core/a11y.js';
import { toast } from '../../components/toast.js';
import { confirmDialog } from '../../components/modal.js';
import { createAddressForm } from '../../components/address-form.js';
import { addressService } from '../../services/address-service.js';
import '../../styles/pages/account-addresses.css';

const MAX_ADDRESSES = 20;

function addressLines(a) {
  return [a.line1, a.line2, a.landmark, `${a.city}, ${a.state} ${a.pincode}`].filter(Boolean).join(', ');
}

function button(label, className, onClick) {
  const b = h('button', { type: 'button', class: `c-button ${className}` }, label);
  b.addEventListener('click', onClick);
  return b;
}

/** @param {{ shell: object, session?: object, params?: object }} ctx */
export async function render({ shell, session, params }, flash = '') {
  const again = (message) => render({ shell, session, params }, message);
  shell.setTitle('Addresses');
  shell.setLoading('Loading your addresses');

  let addresses;
  try {
    addresses = await addressService.list();
  } catch (error) {
    shell.showError(error, { onRetry: () => again() });
    return;
  }

  function showForm(existing) {
    const editing = Boolean(existing);
    const form = createAddressForm({ signedIn: true, initial: existing ?? {} });
    const saveRow = form.el.querySelector('.c-address-form__save');
    if (saveRow) saveRow.hidden = true; // every address here is saved

    const firstOne = addresses.length === 0;
    const defaultBox = h('input', { type: 'checkbox', id: 'sf-address-default', checked: existing?.is_default || firstOne || undefined, disabled: existing?.is_default || firstOne || undefined });
    const defaultRow = h('div', { class: 'c-account-addresses__default' }, [
      defaultBox,
      h('label', { for: 'sf-address-default' }, firstOne ? 'This will be your default address' : 'Make this my default address'),
    ]);
    const error = h('p', { class: 'c-account-addresses__error', role: 'alert' });
    const save = h('button', { type: 'submit', class: 'c-button c-button--primary' }, editing ? 'Save changes' : 'Save address');
    const cancel = button('Cancel', 'c-button--secondary', () => again());
    const element = h('form', { class: 'c-account-addresses__form', novalidate: true }, [
      form.el,
      defaultRow,
      error,
      h('div', { class: 'c-account-addresses__buttons' }, [save, cancel]),
    ]);

    let busy = false;
    element.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      error.textContent = '';
      if (!form.validate()) return;
      const address = form.getAddress();
      if (!address) return;
      busy = true;
      save.disabled = true;
      try {
        const wantsDefault = defaultBox.checked && !existing?.is_default;
        if (editing) await addressService.update(existing.id, { ...address, ...(wantsDefault ? { is_default: true } : {}) });
        else await addressService.create({ ...address, is_default: defaultBox.checked });
        const message = editing ? 'Your address was updated.' : 'Your address was saved.';
        announce(message);
        await again(message);
      } catch (e) {
        busy = false;
        save.disabled = false;
        error.textContent = e?.message || 'We could not save this address. Please try again.';
        toast.fromError(e);
      }
    });

    shell.setTitle(editing ? 'Edit address' : 'Add an address');
    shell.show(element);
    shell.focusHeading();
  }

  async function act(task, message) {
    try {
      await task();
      announce(message);
      await again(message);
    } catch (e) {
      toast.fromError(e);
    }
  }

  async function askDelete(a) {
    const ok = await confirmDialog({
      title: 'Delete this address?',
      message: `${a.full_name}, ${addressLines(a)}. Your past orders will not change.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok) await act(() => addressService.remove(a.id), 'The address was deleted.');
  }

  const cards = addresses.map((a) =>
    h('li', { class: 'c-account-addresses__card' }, [
      h('p', { class: 'c-account-addresses__name' }, [
        h('strong', {}, a.full_name),
        a.is_default ? h('span', { class: 'c-account-addresses__badge' }, 'Default') : null,
      ]),
      h('p', {}, addressLines(a)),
      h('p', { class: 'c-account-addresses__phone' }, `Mobile: ${a.phone}`),
      h('div', { class: 'c-account-addresses__buttons' }, [
        button('Edit', 'c-button--secondary', () => showForm(a)),
        a.is_default ? null : button('Set as default', 'c-button--secondary', () => act(() => addressService.setDefault(a.id), 'Your default address was changed.')),
        button('Delete', 'c-button--secondary', () => askDelete(a)),
      ]),
    ]),
  );

  const full = addresses.length >= MAX_ADDRESSES;
  const add = button('Add a new address', 'c-button--primary', () => showForm(null));
  if (full) add.disabled = true;

  shell.setTitle('Addresses');
  shell.show(
    flash ? h('p', { class: 'c-account-addresses__flash', role: 'status' }, flash) : null,
    addresses.length === 0 ? h('p', { class: 'c-account__empty' }, 'You have not saved an address yet.') : h('ul', { class: 'c-account-addresses__list' }, cards),
    full ? h('p', {}, `You have saved the most addresses allowed (${MAX_ADDRESSES}). Delete one to add another.`) : null,
    h('div', { class: 'c-account-addresses__buttons' }, [add]),
  );
  shell.focusHeading();
}

// END OF FILE
