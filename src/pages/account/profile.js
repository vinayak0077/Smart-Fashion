/**
 * account/profile.js (PLAN_P6 026): view and edit the profile (full name, phone, marketing opt-in) and the avatar.
 * Loaded by src/pages/account.js through import.meta.glob. Exports render({ shell, session }).
 *  - Email is shown, not editable here (changing it is an auth flow, not a profile edit).
 *  - Avatar: JPG/PNG/WebP up to 1 MB; the service checks and uploads; the link shown is the signed link it returns.
 *  - Every action ends in a toast (success or the safe error text). The server checks everything again.
 */
import { h } from '../../core/dom.js';
import { isIndianPhone } from '../../core/validate.js';
import { profileService } from '../../services/profile-service.js';
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';

function initialsOf(name, email) {
  const source = String(name || email || '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : source.slice(0, 2);
  return letters.toUpperCase();
}

function avatarNode(profile, session) {
  const url = profile?.avatar_url;
  if (url) return h('img', { class: 'c-account__avatar', src: url, alt: 'Your profile picture', width: 96, height: 96 });
  return h('div', { class: 'c-account__avatar c-account__avatar--initials', 'aria-hidden': 'true' }, initialsOf(profile?.full_name, session?.email));
}

/** @param {{ shell: object, session: { email?: string }|null }} ctx */
export async function render({ shell, session }) {
  shell.setTitle('Profile');
  shell.setLoading('Loading your profile');

  let profile;
  try {
    profile = await profileService.getProfile();
  } catch (error) {
    shell.showError(error, { onRetry: () => render({ shell, session }) });
    return;
  }

  // ---- avatar
  const avatarHost = h('div', { class: 'c-account__avatar-wrap' }, [avatarNode(profile, session)]);
  const fileInput = h('input', {
    type: 'file',
    id: 'sf-avatar-file',
    class: 'c-account__file',
    accept: 'image/jpeg,image/png,image/webp',
  });
  const avatarHint = h('p', { class: 'c-field__hint' }, 'JPG, PNG or WebP, up to 1 MB.');
  let uploading = false;
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file || uploading) return;
    uploading = true;
    fileInput.disabled = true;
    avatarHint.textContent = 'Uploading...';
    try {
      const result = await profileService.uploadAvatar(file);
      profile = { ...profile, avatar_url: result.avatar_url };
      avatarHost.replaceChildren(avatarNode(profile, session));
      toast.success('Profile picture updated.');
    } catch (error) {
      toast.fromError(error);
    } finally {
      uploading = false;
      fileInput.disabled = false;
      fileInput.value = '';
      avatarHint.textContent = 'JPG, PNG or WebP, up to 1 MB.';
    }
  });

  // ---- details form
  const nameField = createFormField({
    label: 'Full name',
    name: 'full_name',
    value: profile.full_name ?? '',
    required: true,
    autocomplete: 'name',
    maxlength: 120,
  });
  const phoneField = createFormField({
    label: 'Mobile number',
    name: 'phone',
    type: 'tel',
    value: profile.phone ?? '',
    autocomplete: 'tel',
    inputmode: 'tel',
    hint: 'Optional. A 10-digit Indian mobile number.',
    validate: (value) => (value.trim() === '' || isIndianPhone(value) ? null : 'Enter a valid 10-digit mobile number.'),
  });
  const emailField = createFormField({
    label: 'Email',
    name: 'email',
    type: 'email',
    value: session?.email ?? '',
    disabled: true,
    hint: 'To change your email, contact support.',
  });
  const optIn = h('input', { type: 'checkbox', id: 'sf-marketing-opt-in', name: 'marketing_opt_in', checked: Boolean(profile.marketing_opt_in) });
  const optInRow = h('div', { class: 'c-account__check' }, [
    optIn,
    h('label', { for: 'sf-marketing-opt-in' }, 'Send me offers and news by email'),
  ]);

  const saveButton = h('button', { type: 'submit', class: 'c-button c-button--primary' }, 'Save changes');
  const form = h('form', { class: 'c-account__form', novalidate: true }, [
    nameField.el,
    phoneField.el,
    emailField.el,
    optInRow,
    h('div', { class: 'c-account__actions' }, [saveButton]),
  ]);

  let saving = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    const okName = nameField.validate();
    const okPhone = phoneField.validate();
    if (!okName || !okPhone) {
      (okName ? phoneField : nameField).control.focus();
      return;
    }
    saving = true;
    saveButton.disabled = true;
    try {
      profile = await profileService.updateProfile({
        full_name: nameField.getValue(),
        phone: phoneField.getValue(),
        marketing_opt_in: optIn.checked,
      });
      nameField.setValue(profile.full_name ?? '');
      phoneField.setValue(profile.phone ?? '');
      toast.success('Profile saved.');
    } catch (error) {
      const field = error?.details?.field;
      if (field === 'full_name') nameField.setError(error.message);
      else if (field === 'phone') phoneField.setError(error.message);
      toast.fromError(error);
    } finally {
      saving = false;
      saveButton.disabled = false;
    }
  });

  shell.show(
    h('div', { class: 'c-account__avatar-row' }, [
      avatarHost,
      h('div', {}, [h('label', { class: 'c-field__label', for: 'sf-avatar-file' }, 'Profile picture'), fileInput, avatarHint]),
    ]),
    form,
  );
}

// END OF FILE
