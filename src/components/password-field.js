/**
 * password-field.js (PLAN_P4 003): a password input built on createFormField, with a show/hide button and an
 * optional strength meter. The value is never logged, stored or put in the page text.
 * Styles: password-field.css (imported here) and basics.css (.c-field).
 */
import { h } from '../core/dom.js';
import { PASSWORD_MIN_LENGTH, passwordStrength } from '../core/validate.js';
import { createFormField } from './form-field.js';
import '../styles/components/basics.css';
import '../styles/components/password-field.css';

const LEVELS = ['Too weak', 'Fair', 'Good', 'Strong', 'Very strong'];
const ISSUE_TEXT = {
  too_short: `at least ${PASSWORD_MIN_LENGTH} characters`,
  too_long: 'fewer characters (the limit is 72 bytes)',
  needs_letter: 'a letter',
  needs_number: 'a number',
  too_common: 'a less common password',
};

/** Text for the meter. Pure, so it can be tested. */
export function strengthText(password) {
  const { ok, score, issues } = passwordStrength(password);
  if (ok) return { score, label: LEVELS[score], hint: '' };
  return {
    score: 0,
    label: LEVELS[0],
    hint: `Needs ${issues.map((i) => ISSUE_TEXT[i]).filter(Boolean).join(', ')}.`,
  };
}

/**
 * @param {{ label?: string, name?: string, autocomplete?: 'current-password'|'new-password', required?: boolean,
 *           hint?: string, checkStrength?: boolean, showMeter?: boolean, onInput?: (value: string) => void }} [options]
 *   checkStrength: block weak passwords (sign-up, reset). Leave off for login so old passwords still work.
 * @returns {ReturnType<typeof createFormField> & { meter: HTMLElement|null }}
 */
export function createPasswordField({
  label = 'Password',
  name = 'password',
  autocomplete = 'current-password',
  required = true,
  hint,
  checkStrength = false,
  showMeter = false,
  onInput,
} = {}) {
  let meterEl = null;
  let meterBar = null;
  let meterText = null;
  let meterHint = null;

  function updateMeter(value) {
    if (!meterEl) return;
    const empty = value === '';
    meterEl.hidden = empty;
    if (empty) return;
    const { score, label: text, hint: help } = strengthText(value);
    meterEl.dataset.score = String(score);
    meterBar.style.setProperty('--meter-fill', `${score * 25}%`);
    meterText.textContent = `Strength: ${text}`;
    meterHint.textContent = help;
  }

  const field = createFormField({
    label,
    name,
    type: 'password',
    required,
    hint,
    autocomplete,
    maxlength: 72,
    validate: checkStrength
      ? (v) => (passwordStrength(v).ok ? null : 'Use at least 8 characters with a letter and a number.')
      : undefined,
    onInput: (value) => {
      updateMeter(value);
      onInput?.(value);
    },
  });

  // Put the show/hide button next to the input.
  const toggle = h('button', { class: 'c-password__toggle', type: 'button', 'aria-pressed': 'false' }, 'Show');
  toggle.setAttribute('aria-label', `Show ${label.toLowerCase()}`);
  const wrap = h('div', { class: 'c-password' });
  field.control.parentNode.insertBefore(wrap, field.control);
  wrap.append(field.control, toggle);
  toggle.addEventListener('click', () => {
    const show = field.control.type === 'password';
    field.control.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Hide' : 'Show';
    toggle.setAttribute('aria-pressed', show ? 'true' : 'false');
    toggle.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} ${label.toLowerCase()}`);
  });

  if (showMeter) {
    meterBar = h('span', { class: 'c-password-meter__bar' });
    meterText = h('span', { class: 'c-password-meter__text' });
    meterHint = h('span', { class: 'c-password-meter__hint' });
    meterEl = h('div', { class: 'c-password-meter', 'aria-live': 'polite', hidden: true }, [
      h('span', { class: 'c-password-meter__track', 'aria-hidden': 'true' }, [meterBar]),
      meterText,
      meterHint,
    ]);
    field.el.append(meterEl);
  }

  return { ...field, meter: meterEl };
}

// END OF FILE
