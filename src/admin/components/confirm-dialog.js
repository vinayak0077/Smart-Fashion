// @path: src/admin/components/confirm-dialog.js
/**
 * Admin confirm dialog (PLAN_P7 022): a yes/no question with an optional REQUIRED reason (refunds, cancellations,
 * deletions: the reason goes to the audit log on the server). Built on openModal() and createFormField().
 * If you pass onConfirm, the dialog stays open and shows a busy state while it runs; a failure shows a toast and
 * lets the person try again. Without onConfirm the promise resolves with the answer.
 */
import { openModal } from '../../components/modal.js';
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import '../../styles/admin/confirm-dialog.css';

export const REASON_MIN_LENGTH = 5;
export const REASON_MAX_LENGTH = 500;

/**
 * Pure check for the reason text. Returns an error message, or null when fine.
 * @param {string} reason
 * @param {{ min?: number, max?: number }} [limits]
 * @returns {string|null}
 */
export function validateReason(reason, { min = REASON_MIN_LENGTH, max = REASON_MAX_LENGTH } = {}) {
  const text = String(reason ?? '').trim();
  if (text === '') return 'Please give a reason.';
  if (text.length < min) return `Please give a little more detail (at least ${min} characters).`;
  if (text.length > max) return `Please keep the reason under ${max} characters.`;
  return null;
}

/**
 * @param {{ title: string, message: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean,
 *           requireReason?: boolean, reasonLabel?: string, reasonHint?: string,
 *           onConfirm?: (reason: string) => Promise<unknown> }} options
 * @returns {Promise<{ confirmed: boolean, reason: string }>}
 */
export function confirmAction({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  requireReason = false,
  reasonLabel = 'Reason',
  reasonHint,
  onConfirm,
} = {}) {
  const body = h('div', { class: 'a-confirm' }, [h('p', { class: 'a-confirm__message' }, message)]);

  let reasonField = null;
  if (requireReason) {
    reasonField = createFormField({
      label: reasonLabel,
      name: 'reason',
      as: 'textarea',
      rows: 3,
      maxlength: REASON_MAX_LENGTH,
      required: true,
      hint: reasonHint ?? 'This is saved in the activity log.',
      validate: (value) => validateReason(value),
    });
    body.append(reasonField.el);
  }

  const cancel = h('button', { type: 'button', class: 'c-button c-button--secondary' }, cancelLabel);
  const ok = h('button', { type: 'button', class: `c-button ${danger ? 'c-button--danger' : 'c-button--primary'}` }, confirmLabel);
  const modal = openModal({ title, content: body, actions: [cancel, ok], size: 'sm' });

  cancel.addEventListener('click', () => modal.close({ confirmed: false, reason: '' }));

  let busy = false;
  ok.addEventListener('click', async () => {
    if (busy) return;
    if (reasonField && !reasonField.validate()) {
      reasonField.control.focus();
      return;
    }
    const reason = reasonField ? reasonField.getValue().trim() : '';
    if (typeof onConfirm !== 'function') {
      modal.close({ confirmed: true, reason });
      return;
    }
    busy = true;
    ok.disabled = true;
    cancel.disabled = true;
    ok.classList.add('is-loading');
    ok.setAttribute('aria-busy', 'true');
    try {
      await onConfirm(reason);
      modal.close({ confirmed: true, reason });
    } catch (error) {
      toast.fromError(error);
      busy = false;
      ok.disabled = false;
      cancel.disabled = false;
      ok.classList.remove('is-loading');
      ok.removeAttribute('aria-busy');
    }
  });

  return modal.closed.then((result) => (result && typeof result === 'object' && result.confirmed === true ? result : { confirmed: false, reason: '' }));
}

// END OF FILE
