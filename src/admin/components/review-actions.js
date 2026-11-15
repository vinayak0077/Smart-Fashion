// @path: src/admin/components/review-actions.js
/**
 * Review actions (PLAN_P8_reviews 012): approve, hide, reject, send back to waiting, and a private staff note ("investigate").
 * createReviewActions({ review, onChanged }) -> { el }
 *   review = a review row (needs id, status, version). onChanged(result) runs after a move or a note was saved.
 * The browser only checks the reason and note (review-model.js). The database checks reviews.moderate, the version and the
 * allowed move again, writes an audit entry, and recalculates the public rating from APPROVED reviews only.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminReviewService } from '../../services/admin-review-service.js';
import {
  allowedMoves,
  MOVE_LABELS,
  moveNeedsReason,
  NOTE_MAX,
  REASON_MAX,
  REASON_MIN,
  reviewStateLabel,
} from '../lib/review-model.js';
import '../../styles/components/basics.css';
import '../../styles/admin/reviews.css';

const MOVE_DONE = {
  approved: 'Review approved. It now counts in the public rating.',
  hidden: 'Review hidden.',
  rejected: 'Review rejected.',
  pending: 'Review sent back to waiting.',
};

function textArea({ id, label, hint, maxlength }) {
  const area = h('textarea', { id, class: 'a-reviews__textarea', rows: '3', maxlength: String(maxlength) });
  const error = h('p', { class: 'a-reviews__error', role: 'alert' });
  error.hidden = true;
  const el = h('div', { class: 'a-reviews__field' }, [
    h('label', { for: id, class: 'a-reviews__label' }, label),
    hint ? h('p', { class: 'a-reviews__hint' }, hint) : null,
    area,
    error,
  ]);
  return {
    el,
    area,
    setError(message) {
      error.textContent = message || '';
      error.hidden = !message;
    },
  };
}

/** @param {{ review: object, onChanged?: (result: object) => void }} options */
export function createReviewActions({ review, onChanged } = {}) {
  const state = { status: review?.status, version: Number.isInteger(review?.version) ? review.version : null };
  const root = h('div', { class: 'a-reviews__actions' });
  const message = h('p', { class: 'a-orders__message', role: 'alert' });
  message.hidden = true;

  function showMessage(text) {
    message.textContent = text || '';
    message.hidden = !text;
  }

  function setBusy(busy) {
    root.querySelectorAll('button, textarea').forEach((node) => {
      node.disabled = busy;
    });
  }

  function render() {
    root.replaceChildren();
    root.append(message);

    const moves = allowedMoves(state.status);
    const moveBox = h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, `Moderate (now: ${reviewStateLabel(state.status)})`)]);
    if (moves.length === 0) {
      moveBox.append(h('p', { class: 'a-orders__hint' }, 'This review cannot be moved from its current state.'));
    } else {
      const buttons = h('div', { class: 'a-reviews__move-buttons' });
      const reason = textArea({
        id: 'review-reason',
        label: 'Reason',
        hint: `Needed to hide or reject (${REASON_MIN} to ${REASON_MAX} characters). It is saved in the activity log.`,
        maxlength: REASON_MAX,
      });
      const confirm = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Confirm');
      const back = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Cancel');
      const panel = h('div', { class: 'a-reviews__panel' }, [reason.el, h('div', { class: 'a-reviews__row' }, [confirm, back])]);
      panel.hidden = true;
      let chosen = null;

      for (const to of moves) {
        const button = h('button', { type: 'button', class: `c-button ${to === 'rejected' ? 'c-button--danger' : 'c-button--secondary'}` }, MOVE_LABELS[to] || to);
        button.addEventListener('click', () => {
          chosen = to;
          showMessage('');
          reason.setError('');
          reason.el.hidden = false;
          confirm.textContent = MOVE_LABELS[to] || 'Confirm';
          panel.hidden = false;
          reason.area.focus();
        });
        buttons.append(button);
      }

      back.addEventListener('click', () => {
        chosen = null;
        panel.hidden = true;
      });

      confirm.addEventListener('click', async () => {
        if (!chosen) return;
        showMessage('');
        reason.setError('');
        setBusy(true);
        try {
          const result = await adminReviewService.moderate({
            id: review.id,
            to: chosen,
            reason: reason.area.value,
            from: state.status,
            expectedVersion: state.version,
          });
          toast.success(MOVE_DONE[chosen] || 'Review updated.');
          if (typeof onChanged === 'function') onChanged(result);
        } catch (error) {
          const reasonError = error?.details?.errors?.reason;
          if (reasonError) reason.setError(reasonError);
          else showMessage(userMessage(error));
          setBusy(false);
        }
      });

      moveBox.append(buttons, panel);
      // The reason box only matters for hide and reject; it stays optional for the other moves.
      buttons.addEventListener('click', () => {
        const label = chosen && moveNeedsReason(chosen) ? 'Reason (required)' : 'Reason (optional)';
        const labelEl = reason.el.querySelector('label');
        if (labelEl) labelEl.textContent = label;
      });
    }
    root.append(moveBox);

    const note = textArea({
      id: 'review-note',
      label: 'Private staff note',
      hint: 'Use this to investigate a review. Customers never see it, and the review state does not change.',
      maxlength: NOTE_MAX,
    });
    const save = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Save note');
    save.addEventListener('click', async () => {
      showMessage('');
      note.setError('');
      setBusy(true);
      try {
        const result = await adminReviewService.addNote({ id: review.id, note: note.area.value, expectedVersion: state.version });
        toast.success('Note saved.');
        if (typeof onChanged === 'function') onChanged(result);
      } catch (error) {
        const noteError = error?.details?.errors?.note;
        if (noteError) note.setError(noteError);
        else showMessage(userMessage(error));
        setBusy(false);
      }
    });
    root.append(h('div', { class: 'a-orders__block' }, [note.el, h('div', { class: 'a-reviews__row' }, [save])]));
  }

  render();
  return { el: root };
}

// END OF FILE
