/**
 * address-form.js (PLAN_P5 009): contact + delivery address for checkout.
 *  - Guests: an email field, then the address form (PART 5.8 additions: guest checkout needs email + phone).
 *  - Signed-in customers with saved addresses: a list to pick from (the default is pre-selected) and "Use a different address".
 *  - PIN code: when a valid 6-digit PIN is typed or picked, `onPinChange(pin)` runs so the page can ask quote_cart about it.
 * It validates for friendly messages only; the server checks everything again.
 * Styles: ../styles/components/address-form.css
 */
import { h } from '../core/dom.js';
import { createFormField } from './form-field.js';
import { INDIAN_STATES, cleanAddress, validateAddress, validateContact } from '../pages/lib/checkout-state.js';
import { isPin } from '../core/validate.js';
import '../styles/components/address-form.css';

let counter = 0;

function describeSaved(a) {
  const lines = [a.line1, a.line2, a.landmark, `${a.city}, ${a.state} ${a.pincode}`].filter(Boolean);
  return lines.join(', ');
}

/**
 * @param {{ signedIn?: boolean, email?: string, savedAddresses?: object[], initial?: Record<string,string>,
 *           onChange?: (state: { valid: boolean, address: object|null, pincode: string, email: string }) => void,
 *           onPinChange?: (pin: string) => void }} options
 * @returns {{ el: HTMLElement, getAddress: () => object|null, getEmail: () => string, getPincode: () => string,
 *             wantsToSave: () => boolean, isValid: () => boolean, validate: () => boolean, setPinStatus: (text: string, tone?: 'info'|'error'|'success') => void,
 *             setDisabled: (disabled: boolean) => void, snapshot: () => object }}
 */
export function createAddressForm({ signedIn = false, email = '', savedAddresses = [], initial = {}, onChange, onPinChange } = {}) {
  counter += 1;
  const groupName = `sf-saved-address-${counter}`;
  const saved = Array.isArray(savedAddresses) ? savedAddresses : [];
  let useSaved = saved.length > 0 && !initial?.line1;
  let selectedSavedId = (saved.find((a) => a.is_default) ?? saved[0])?.id ?? null;
  let lastPin = '';
  let disabled = false;

  // ---- fields -------------------------------------------------------------------------------
  const emailField = signedIn
    ? null
    : createFormField({
        label: 'Email address',
        name: 'email',
        type: 'email',
        value: email || initial.email || '',
        required: true,
        autocomplete: 'email',
        hint: 'We send your order confirmation here.',
        validate: (v) => validateContact({ email: v }).errors.email ?? null,
        onInput: () => notify(),
      });

  const fields = {
    full_name: createFormField({ label: 'Full name', name: 'full_name', value: initial.full_name ?? '', required: true, autocomplete: 'name', maxlength: 100, validate: (v) => validateAddress({ ...read(), full_name: v }).errors.full_name ?? null, onInput: () => notify() }),
    phone: createFormField({ label: 'Mobile number', name: 'phone', type: 'tel', inputmode: 'numeric', value: initial.phone ?? '', required: true, autocomplete: 'tel-national', validate: (v) => validateAddress({ ...read(), phone: v }).errors.phone ?? null, onInput: () => notify() }),
    line1: createFormField({ label: 'Address line 1', name: 'line1', value: initial.line1 ?? '', required: true, autocomplete: 'address-line1', maxlength: 150, validate: (v) => validateAddress({ ...read(), line1: v }).errors.line1 ?? null, onInput: () => notify() }),
    line2: createFormField({ label: 'Address line 2 (optional)', name: 'line2', value: initial.line2 ?? '', autocomplete: 'address-line2', maxlength: 150, onInput: () => notify() }),
    landmark: createFormField({ label: 'Landmark (optional)', name: 'landmark', value: initial.landmark ?? '', maxlength: 100, onInput: () => notify() }),
    city: createFormField({ label: 'City', name: 'city', value: initial.city ?? '', required: true, autocomplete: 'address-level2', maxlength: 80, validate: (v) => validateAddress({ ...read(), city: v }).errors.city ?? null, onInput: () => notify() }),
    state: createFormField({
      label: 'State',
      name: 'state',
      as: 'select',
      value: initial.state ?? '',
      required: true,
      autocomplete: 'address-level1',
      options: [{ value: '', label: 'Choose a state' }, ...INDIAN_STATES.map((s) => ({ value: s, label: s }))],
      validate: (v) => validateAddress({ ...read(), state: v }).errors.state ?? null,
      onInput: () => notify(),
    }),
    pincode: createFormField({
      label: 'PIN code',
      name: 'pincode',
      inputmode: 'numeric',
      value: initial.pincode ?? '',
      required: true,
      autocomplete: 'postal-code',
      maxlength: 6,
      validate: (v) => validateAddress({ ...read(), pincode: v }).errors.pincode ?? null,
      onInput: () => notify(),
    }),
  };
  const order = ['full_name', 'phone', 'line1', 'line2', 'landmark', 'city', 'state', 'pincode'];

  const pinStatus = h('p', { class: 'c-address-form__pin-status', role: 'status' });
  pinStatus.hidden = true;

  const saveBox = h('input', { type: 'checkbox', id: `${groupName}-save`, class: 'c-address-form__check' });
  const saveRow = signedIn
    ? h('div', { class: 'c-address-form__save' }, [saveBox, h('label', { for: `${groupName}-save` }, 'Save this address to my account')])
    : null;

  function read() {
    const out = {};
    for (const key of order) out[key] = fields[key].getValue();
    return out;
  }

  // ---- saved addresses ---------------------------------------------------------------------------------
  const newForm = h('div', { class: 'c-address-form__grid' }, [
    fields.full_name.el,
    fields.phone.el,
    h('p', { class: 'c-address-form__note c-address-form__wide' }, 'Mobile number: 10 digits. We use it only for delivery updates.'),
    h('div', { class: 'c-address-form__wide' }, [fields.line1.el]),
    h('div', { class: 'c-address-form__wide' }, [fields.line2.el]),
    fields.landmark.el,
    fields.city.el,
    fields.state.el,
    h('div', { class: 'c-address-form__pin' }, [fields.pincode.el, pinStatus]),
  ]);

  let savedBlock = null;
  if (saved.length > 0) {
    const rows = saved.map((a) => {
      const id = `${groupName}-${a.id}`;
      const input = h('input', {
        type: 'radio',
        name: groupName,
        id,
        value: a.id,
        checked: !useSaved ? false : a.id === selectedSavedId,
        onChange: () => {
          useSaved = true;
          selectedSavedId = a.id;
          refreshMode();
          notify(true);
        },
      });
      return h('li', { class: 'c-address-form__saved-item' }, [
        input,
        h('label', { for: id }, [h('strong', {}, a.full_name), h('span', { class: 'c-address-form__saved-text' }, describeSaved(a)), h('span', { class: 'c-address-form__saved-phone' }, a.phone)]),
      ]);
    });
    const otherId = `${groupName}-other`;
    const other = h('li', { class: 'c-address-form__saved-item' }, [
      h('input', {
        type: 'radio',
        name: groupName,
        id: otherId,
        value: '',
        checked: !useSaved,
        onChange: () => {
          useSaved = false;
          refreshMode();
          notify(true);
        },
      }),
      h('label', { for: otherId }, [h('strong', {}, 'Use a different address')]),
    ]);
    savedBlock = h('ul', { class: 'c-address-form__saved' }, [...rows, other]);
  }

  function refreshMode() {
    newForm.hidden = useSaved;
    if (saveRow) saveRow.hidden = useSaved;
  }

  // ---- state ----------------------------------------------------------------------------------------
  function currentAddress() {
    if (useSaved) {
      const a = saved.find((x) => x.id === selectedSavedId);
      return a ? { ...a } : null;
    }
    return cleanAddress(read());
  }
  function currentPincode() {
    const a = currentAddress();
    return a?.pincode ? String(a.pincode).trim() : '';
  }
  function emailValue() {
    return emailField ? emailField.getValue().trim() : email;
  }
  function addressValid() {
    const a = currentAddress();
    return a ? validateAddress(a).valid : false;
  }
  function contactValid() {
    return validateContact({ email: emailValue(), signedIn }).valid;
  }
  function isValid() {
    return addressValid() && contactValid();
  }

  function notify(forcePin = false) {
    const pin = currentPincode();
    if (isPin(pin) && (pin !== lastPin || forcePin)) {
      lastPin = pin;
      onPinChange?.(pin);
    } else if (!isPin(pin)) {
      lastPin = '';
    }
    onChange?.({ valid: isValid(), address: currentAddress(), pincode: pin, email: emailValue() });
  }

  const section = h('fieldset', { class: 'c-address-form', disabled: disabled || undefined }, [
    h('legend', { class: 'c-address-form__legend' }, signedIn ? 'Delivery address' : 'Contact and delivery'),
    emailField ? h('div', { class: 'c-address-form__contact' }, [emailField.el]) : null,
    savedBlock,
    newForm,
    saveRow,
  ]);
  refreshMode();

  // Tell the page about the starting state (and the starting PIN), after it has attached its handlers.
  queueMicrotask(() => notify(true));

  return {
    el: section,
    getAddress: currentAddress,
    getEmail: emailValue,
    getPincode: currentPincode,
    wantsToSave: () => Boolean(signedIn && !useSaved && saveBox.checked),
    isValid,
    /** Shows every message and moves focus to the first problem. Returns true when all is valid. */
    validate() {
      let ok = true;
      let firstBad = null;
      if (emailField && !emailField.validate()) {
        ok = false;
        firstBad = emailField;
      }
      if (!useSaved) {
        for (const key of order) {
          if (!fields[key].validate()) {
            ok = false;
            firstBad = firstBad ?? fields[key];
          }
        }
      } else if (!addressValid()) {
        ok = false;
      }
      firstBad?.control.focus();
      return ok;
    },
    setPinStatus(text, tone = 'info') {
      pinStatus.textContent = text || '';
      pinStatus.hidden = !text;
      pinStatus.dataset.tone = tone;
    },
    setDisabled(next) {
      disabled = Boolean(next);
      section.disabled = disabled;
    },
    /** Everything typed, for keeping a draft if the session expires (never a card or a password). */
    snapshot() {
      return { ...read(), email: emailValue() };
    },
  };
}

// END OF FILE
