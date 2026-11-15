/**
 * auth-forms.js (PLAN_P4 005): the login, sign-up and forgot-password forms, the "check your inbox" state and the
 * Google button. The auth service is passed in (no data code here). Rules (PART 5.3, D12):
 *  - messages never reveal whether an email has an account;
 *  - the submit button is disabled while working (no double submit);
 *  - nothing says "signed in" or "registered" until the service really succeeded;
 *  - passwords are never logged or shown.
 * Styles: auth-forms.css (imported here), basics.css.
 */
import { h } from '../core/dom.js';
import { isAppError, userMessage } from '../core/errors.js';
import { isEmail } from '../core/validate.js';
import { createCaptcha } from './captcha.js';
import { createFormField } from './form-field.js';
import { createPasswordField } from './password-field.js';
import '../styles/components/basics.css';
import '../styles/components/auth-forms.css';

const SAFE_CODES = ['NETWORK', 'RATE_LIMITED', 'CONFIG_MISSING', 'SERVER_ERROR'];
const SECURITY_CHECK_TEXT = 'Please complete the security check.';
export const RESEND_SECONDS = 60;

/** Text for a failed sign-in. Only transport problems get their own text; everything else is one sentence. */
export function loginErrorText(error) {
  if (isAppError(error) && SAFE_CODES.includes(error.code)) return userMessage(error);
  return 'We could not sign you in. Check your email and password. If you just signed up, confirm your email first.';
}

function messageBox() {
  const el = h('p', { class: 'c-auth-message', hidden: true });
  return {
    el,
    show(type, text) {
      el.textContent = text;
      el.dataset.type = type;
      el.setAttribute('role', type === 'error' ? 'alert' : 'status');
      el.hidden = false;
    },
    clear() {
      el.textContent = '';
      el.hidden = true;
    },
  };
}

/** Runs `task` once at a time; the button shows `busyLabel` meanwhile. A task that returns 'leave' keeps the button off. */
function guardSubmit({ form, button, idleLabel, busyLabel, task, onError }) {
  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    button.disabled = true;
    button.textContent = busyLabel;
    let leaving = false;
    try {
      leaving = (await task()) === 'leave';
    } catch (error) {
      onError(error);
    } finally {
      if (!leaving) {
        busy = false;
        button.disabled = false;
        button.textContent = idleLabel;
      }
    }
  });
}

function firstInvalid(fields) {
  let first = null;
  for (const field of fields) {
    if (!field.validate() && !first) first = field;
  }
  first?.control.focus();
  return first === null;
}

const emailRule = (value) => (isEmail(value) ? null : 'Enter a valid email address.');

function emailField() {
  return createFormField({ label: 'Email', name: 'email', type: 'email', required: true, autocomplete: 'email', inputmode: 'email', maxlength: 254, validate: emailRule });
}

/**
 * @param {{ auth: { signIn: Function }, onSignedIn: (session: object) => Promise<void>|void, forgotHref: string, captcha?: ReturnType<typeof createCaptcha> }} options
 */
export function createLoginForm({ auth, onSignedIn, forgotHref, captcha = createCaptcha() }) {
  const email = emailField();
  const password = createPasswordField({ label: 'Password', name: 'password', autocomplete: 'current-password' });
  const remember = h('input', { class: 'c-auth-check__input', type: 'checkbox', name: 'remember', checked: true });
  const message = messageBox();
  const submit = h('button', { class: 'c-button c-button--primary c-auth-submit', type: 'submit' }, 'Log in');
  const form = h('form', { class: 'c-auth-form', novalidate: true, 'aria-label': 'Log in' }, [
    email.el,
    password.el,
    h('div', { class: 'c-auth-row' }, [
      h('label', { class: 'c-auth-check' }, [remember, h('span', {}, 'Remember me')]),
      h('a', { class: 'c-auth-link', href: forgotHref }, 'Forgot password?'),
    ]),
    captcha.el,
    message.el,
    submit,
  ]);

  guardSubmit({
    form,
    button: submit,
    idleLabel: 'Log in',
    busyLabel: 'Logging in\u2026',
    onError: (error) => {
      message.show('error', loginErrorText(error));
      captcha.reset();
    },
    task: async () => {
      message.clear();
      if (!firstInvalid([email, password])) return undefined;
      const token = captcha.getToken();
      if (captcha.enabled && !token) {
        message.show('error', SECURITY_CHECK_TEXT);
        return undefined;
      }
      const session = await auth.signIn({ email: email.getValue(), password: password.getValue(), remember: remember.checked, captchaToken: token || undefined });
      await onSignedIn(session);
      return 'leave';
    },
  });

  return { el: form, focus: () => email.control.focus(), destroy: () => captcha.destroy() };
}

/**
 * @param {{ auth: { signUp: Function }, onSignedUp: (info: { email: string, resend: (captchaToken?: string) => Promise<void> }) => void, captcha?: ReturnType<typeof createCaptcha> }} options
 */
export function createSignupForm({ auth, onSignedUp, captcha = createCaptcha() }) {
  const fullName = createFormField({
    label: 'Full name',
    name: 'fullName',
    required: true,
    autocomplete: 'name',
    maxlength: 100,
    validate: (v) => (v.trim().length < 2 ? 'Enter your full name.' : null),
  });
  const email = emailField();
  const password = createPasswordField({ label: 'Password', name: 'password', autocomplete: 'new-password', checkStrength: true, showMeter: true, hint: 'At least 8 characters, with a letter and a number.' });
  const confirm = createPasswordField({ label: 'Confirm password', name: 'confirmPassword', autocomplete: 'new-password' });
  const message = messageBox();
  const submit = h('button', { class: 'c-button c-button--primary c-auth-submit', type: 'submit' }, 'Create account');
  const form = h('form', { class: 'c-auth-form', novalidate: true, 'aria-label': 'Create account' }, [fullName.el, email.el, password.el, confirm.el, captcha.el, message.el, submit]);

  guardSubmit({
    form,
    button: submit,
    idleLabel: 'Create account',
    busyLabel: 'Creating account\u2026',
    onError: (error) => {
      message.show('error', userMessage(error));
      captcha.reset();
    },
    task: async () => {
      message.clear();
      const fieldsOk = firstInvalid([fullName, email, password]);
      let matches = true;
      if (confirm.getValue() !== password.getValue()) {
        confirm.setError('The passwords do not match.');
        matches = false;
        if (fieldsOk) confirm.control.focus();
      } else {
        confirm.setError(null);
      }
      if (!fieldsOk || !matches) return undefined;
      const token = captcha.getToken();
      if (captcha.enabled && !token) {
        message.show('error', SECURITY_CHECK_TEXT);
        return undefined;
      }
      const details = { email: email.getValue(), password: password.getValue(), fullName: fullName.getValue() };
      await auth.signUp({ ...details, captchaToken: token || undefined });
      // The password stays only inside this closure (for "resend") and goes away when the page does.
      onSignedUp({ email: details.email.trim(), resend: (captchaToken) => auth.signUp({ ...details, captchaToken }) });
      return 'leave';
    },
  });

  return { el: form, focus: () => fullName.control.focus(), destroy: () => captcha.destroy() };
}

/** @param {{ auth: { resetPasswordRequest: Function }, captcha?: ReturnType<typeof createCaptcha> }} options */
export function createForgotForm({ auth, captcha = createCaptcha() }) {
  const email = emailField();
  const message = messageBox();
  const submit = h('button', { class: 'c-button c-button--primary c-auth-submit', type: 'submit' }, 'Send reset link');
  const form = h('form', { class: 'c-auth-form', novalidate: true, 'aria-label': 'Reset your password' }, [email.el, captcha.el, message.el, submit]);

  guardSubmit({
    form,
    button: submit,
    idleLabel: 'Send reset link',
    busyLabel: 'Sending\u2026',
    onError: (error) => {
      message.show('error', userMessage(error));
      captcha.reset();
    },
    task: async () => {
      message.clear();
      if (!firstInvalid([email])) return undefined;
      const token = captcha.getToken();
      if (captcha.enabled && !token) {
        message.show('error', SECURITY_CHECK_TEXT);
        return undefined;
      }
      const address = email.getValue().trim();
      await auth.resetPasswordRequest(address, token || undefined);
      // The same words whether or not the email has an account.
      form.replaceChildren(
        h('p', { class: 'c-auth-message', 'data-type': 'success', role: 'status' }, `If an account exists for ${address}, we have sent a link to reset the password. Check your inbox and your spam folder.`),
      );
      return 'leave';
    },
  });

  return { el: form, focus: () => email.control.focus(), destroy: () => captcha.destroy() };
}

/**
 * The state after sign-up: the person is NOT signed in until they open the email.
 * @param {{ email: string, onResend: (captchaToken?: string) => Promise<void>, changeHref: string, captcha?: ReturnType<typeof createCaptcha> }} options
 */
export function createCheckInbox({ email, onResend, changeHref, captcha = createCaptcha() }) {
  const message = messageBox();
  const button = h('button', { class: 'c-button c-button--secondary', type: 'button' }, 'Resend email');
  let timer = null;
  let busy = false;

  function startCooldown() {
    let left = RESEND_SECONDS;
    button.disabled = true;
    button.textContent = `Resend email (${left}s)`;
    timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(timer);
        timer = null;
        button.disabled = false;
        button.textContent = 'Resend email';
      } else {
        button.textContent = `Resend email (${left}s)`;
      }
    }, 1000);
  }

  button.addEventListener('click', async () => {
    if (busy || timer) return;
    const token = captcha.getToken();
    if (captcha.enabled && !token) {
      message.show('error', SECURITY_CHECK_TEXT);
      return;
    }
    busy = true;
    button.disabled = true;
    message.clear();
    try {
      await onResend(token || undefined);
      message.show('success', 'If the email has not arrived, check your spam folder. We sent it again.');
      startCooldown();
    } catch (error) {
      message.show('error', userMessage(error));
      button.disabled = false;
    } finally {
      captcha.reset();
      busy = false;
    }
  });

  const el = h('section', { class: 'c-auth-inbox', 'aria-labelledby': 'auth-inbox-title' }, [
    h('h2', { class: 'c-auth-inbox__title', id: 'auth-inbox-title', tabindex: '-1' }, 'Check your inbox'),
    h('p', {}, `We sent a confirmation link to ${email}. Open it to finish creating your account. You will not be signed in until you do.`),
    captcha.el,
    message.el,
    button,
    h('a', { class: 'c-auth-link', href: changeHref }, 'Use a different email'),
  ]);

  return { el, focus: () => el.querySelector('h2')?.focus(), destroy: () => { if (timer) clearInterval(timer); captcha.destroy(); } };
}

/** "Continue with Google". It only starts the real redirect; any failure is shown, never hidden. */
export function createGoogleButton({ auth, next, label = 'Continue with Google' }) {
  const message = messageBox();
  const button = h('button', { class: 'c-button c-button--secondary c-auth-google', type: 'button' }, label);
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    message.clear();
    try {
      await auth.signInWithGoogle({ next });
      // The browser is leaving for Google: keep the button off.
    } catch (error) {
      message.show('error', userMessage(error));
      button.disabled = false;
    }
  });
  return { el: h('div', { class: 'c-auth-google-wrap' }, [button, message.el]) };
}

/**
 * Reset-password page form (the person arrived from the email link and has a recovery session).
 * @param {{ auth: { updatePassword: Function }, onDone: () => Promise<void>|void }} options
 */
export function createNewPasswordForm({ auth, onDone }) {
  const password = createPasswordField({ label: 'New password', name: 'password', autocomplete: 'new-password', checkStrength: true, showMeter: true, hint: 'At least 8 characters, with a letter and a number.' });
  const confirm = createPasswordField({ label: 'Confirm new password', name: 'confirmPassword', autocomplete: 'new-password' });
  const message = messageBox();
  const submit = h('button', { class: 'c-button c-button--primary c-auth-submit', type: 'submit' }, 'Save new password');
  const form = h('form', { class: 'c-auth-form', novalidate: true, 'aria-label': 'Choose a new password' }, [password.el, confirm.el, message.el, submit]);

  guardSubmit({
    form,
    button: submit,
    idleLabel: 'Save new password',
    busyLabel: 'Saving\u2026',
    onError: (error) => message.show('error', userMessage(error)),
    task: async () => {
      message.clear();
      const strongEnough = firstInvalid([password]);
      const matches = confirm.getValue() === password.getValue();
      confirm.setError(matches ? null : 'The passwords do not match.');
      if (strongEnough && !matches) confirm.control.focus();
      if (!strongEnough || !matches) return undefined;
      await auth.updatePassword(password.getValue());
      await onDone();
      return 'leave';
    },
  });

  return { el: form, focus: () => password.control.focus() };
}

// END OF FILE
