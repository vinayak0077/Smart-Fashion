// @path: src/pages/account/settings.js
/**
 * account/settings.js (PLAN_P6 034): password, communication preferences and the account deletion request.
 * Section module loaded by src/pages/account.js for /account/settings. Exports render({ shell, session, params }).
 *  - Password: asks for the current password first (a fresh sign-in = "recent login"), then authService.updatePassword.
 *  - Communication: the marketing e-mail tick (profileService.updateProfile). Order e-mails about your own orders are always sent.
 *  - Deletion: profileService.requestAccountDeletion(reason) after a confirm box. Nothing is deleted at once; staff process the
 *    request later (D34). Asking again returns the open request.
 * The server checks everything again.
 */
import { h } from '../../core/dom.js';
import { announce } from '../../core/a11y.js';
import { toast } from '../../components/toast.js';
import { confirmDialog } from '../../components/modal.js';
import { createFormField } from '../../components/form-field.js';
import { authService } from '../../services/auth-service.js';
import { profileService } from '../../services/profile-service.js';
import '../../styles/pages/account-settings.css';

function passwordSection(session) {
  const current = createFormField({ label: 'Current password', name: 'current_password', type: 'password', required: true, autocomplete: 'current-password' });
  const next = createFormField({
    label: 'New password',
    name: 'new_password',
    type: 'password',
    required: true,
    autocomplete: 'new-password',
    hint: 'Use a long password that you do not use anywhere else.',
  });
  const again = createFormField({ label: 'Repeat the new password', name: 'new_password_again', type: 'password', required: true, autocomplete: 'new-password' });
  const error = h('p', { class: 'c-account-settings__error', role: 'alert' });
  const save = h('button', { type: 'submit', class: 'c-button c-button--primary' }, 'Change password');
  const form = h('form', { class: 'c-account__form', novalidate: true }, [current.el, next.el, again.el, error, h('div', { class: 'c-account__actions' }, [save])]);

  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    error.textContent = '';
    const ok = [current.validate(), next.validate(), again.validate()];
    if (ok.includes(false)) return;
    if (next.getValue() !== again.getValue()) {
      again.setError('The two new passwords do not match.');
      again.control.focus();
      return;
    }
    busy = true;
    save.disabled = true;
    try {
      // Recent login: confirm the current password with a fresh sign-in before changing it.
      await authService.signIn({ email: session?.email, password: current.getValue() });
      await authService.updatePassword(next.getValue());
      [current, next, again].forEach((f) => f.setValue(''));
      announce('Your password was changed.');
      toast.success('Your password was changed.');
    } catch (e) {
      const field = e?.details?.field;
      if (field === 'password') next.setError(e.message);
      else error.textContent = e?.message || 'We could not change your password. Please try again.';
      toast.fromError(e);
    } finally {
      busy = false;
      save.disabled = false;
    }
  });
  return h('section', { class: 'c-account-settings__section', 'aria-labelledby': 'sf-settings-password' }, [h('h2', { id: 'sf-settings-password' }, 'Password'), form]);
}

function communicationSection(profile) {
  const box = h('input', { type: 'checkbox', id: 'sf-settings-marketing', checked: Boolean(profile.marketing_opt_in) });
  const save = h('button', { type: 'submit', class: 'c-button c-button--primary' }, 'Save preferences');
  const form = h('form', { class: 'c-account__form', novalidate: true }, [
    h('div', { class: 'c-account__check' }, [box, h('label', { for: 'sf-settings-marketing' }, 'Send me offers and news by email')]),
    h('p', { class: 'c-account-settings__note' }, 'You will always get emails about your own orders, returns and support requests.'),
    h('div', { class: 'c-account__actions' }, [save]),
  ]);
  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    save.disabled = true;
    try {
      await profileService.updateProfile({ marketing_opt_in: box.checked });
      toast.success('Preferences saved.');
    } catch (e) {
      toast.fromError(e);
    } finally {
      busy = false;
      save.disabled = false;
    }
  });
  return h('section', { class: 'c-account-settings__section', 'aria-labelledby': 'sf-settings-comm' }, [h('h2', { id: 'sf-settings-comm' }, 'Communication preferences'), form]);
}

function deletionSection() {
  const reason = createFormField({ label: 'Why are you leaving? (optional)', name: 'deletion_reason', as: 'textarea', rows: 3, maxlength: 1000 });
  const status = h('p', { class: 'c-account-settings__note', role: 'status' });
  const send = h('button', { type: 'submit', class: 'c-button c-button--secondary' }, 'Request account deletion');
  const form = h('form', { class: 'c-account__form', novalidate: true }, [
    h('p', {}, 'Your account is not deleted at once. Our team reviews the request and emails you. Orders we must keep for tax records are not erased.'),
    reason.el,
    status,
    h('div', { class: 'c-account__actions' }, [send]),
  ]);
  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const ok = await confirmDialog({
      title: 'Request account deletion?',
      message: 'We will review your request and email you. You can keep using your account until then.',
      confirmLabel: 'Send request',
      danger: true,
    });
    if (!ok) return;
    busy = true;
    send.disabled = true;
    try {
      const result = await profileService.requestAccountDeletion(reason.getValue());
      const message = result.created ? 'We received your deletion request. Our team will review it and email you.' : 'You already have an open deletion request. Our team will email you.';
      status.textContent = message;
      announce(message);
    } catch (e) {
      toast.fromError(e);
    } finally {
      busy = false;
      send.disabled = false;
    }
  });
  return h('section', { class: 'c-account-settings__section', 'aria-labelledby': 'sf-settings-delete' }, [h('h2', { id: 'sf-settings-delete' }, 'Delete my account'), form]);
}

/** @param {{ shell: object, session?: { email?: string }|null }} ctx */
export async function render({ shell, session }) {
  shell.setTitle('Settings');
  shell.setLoading('Loading your settings');
  let profile;
  try {
    profile = await profileService.getProfile();
  } catch (error) {
    shell.showError(error, { onRetry: () => render({ shell, session }) });
    return;
  }
  shell.show(passwordSection(session), communicationSection(profile), deletionSection());
  shell.focusHeading();
}

// END OF FILE
