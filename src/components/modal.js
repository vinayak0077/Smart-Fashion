/**
 * modal.js (PLAN_P2 file 043): a centred dialog with focus trap, Escape and backdrop close, focus returned to the opener.
 * Only one modal is open at a time (opening a second closes the first).
 */
import { getFocusable, rememberFocus, trapFocus } from '../core/a11y.js';
import { lockScroll, unlockScroll } from './drawer.js';
import { icon } from './icons.js';
import '../styles/components/basics.css';
import '../styles/components/modal.css';

let current = null;
let counter = 0;

/**
 * @param {{ title: string, content?: Node|string, actions?: Node[], size?: 'sm'|'md'|'lg', dismissible?: boolean, onClose?: () => void }} options
 * @returns {{ el: HTMLElement, close: (result?: unknown) => void, closed: Promise<unknown> }}
 */
export function openModal({ title, content, actions = [], size = 'md', dismissible = true, onClose } = {}) {
  if (!title) throw new Error('openModal(): a title is required');
  current?.close();

  counter += 1;
  const titleId = `sf-modal-title-${counter}`;
  const restoreFocus = rememberFocus();
  let done = false;
  let resolveClosed;
  const closed = new Promise((resolve) => {
    resolveClosed = resolve;
  });

  const root = document.createElement('div');
  root.className = 'c-modal';
  const backdrop = document.createElement('div');
  backdrop.className = 'c-modal__backdrop';
  const dialog = document.createElement('div');
  dialog.className = `c-modal__dialog c-modal__dialog--${size}`;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', titleId);

  const heading = document.createElement('h2');
  heading.className = 'c-modal__title';
  heading.id = titleId;
  heading.textContent = title;

  const body = document.createElement('div');
  body.className = 'c-modal__body';
  if (typeof content === 'string') body.textContent = content;
  else if (content) body.append(content);

  dialog.append(heading);
  if (dismissible) {
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'c-modal__close';
    x.setAttribute('aria-label', 'Close');
    x.append(icon('close'));
    x.addEventListener('click', () => close());
    dialog.append(x);
  }
  dialog.append(body);
  if (actions.length) {
    const footer = document.createElement('div');
    footer.className = 'c-modal__actions';
    footer.append(...actions);
    dialog.append(footer);
  }
  root.append(backdrop, dialog);

  function onKeydown(event) {
    if (event.key === 'Escape' && dismissible) {
      event.stopPropagation();
      close();
    }
  }

  function close(result) {
    if (done) return;
    done = true;
    document.removeEventListener('keydown', onKeydown);
    release();
    root.remove();
    unlockScroll();
    restoreFocus();
    if (current === controller) current = null;
    onClose?.();
    resolveClosed(result);
  }

  if (dismissible) backdrop.addEventListener('click', () => close());
  document.body.append(root);
  lockScroll();
  const release = trapFocus(dialog);
  document.addEventListener('keydown', onKeydown);
  const first = getFocusable(body)[0] ?? getFocusable(dialog)[0] ?? dialog;
  if (!first.hasAttribute?.('tabindex') && first === dialog) dialog.setAttribute('tabindex', '-1');
  first.focus?.();

  const controller = { el: root, close, closed };
  current = controller;
  return controller;
}

/**
 * Yes/no question. Resolves true when confirmed, false for cancel, Escape or backdrop.
 * @param {{ title: string, message: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean }} options
 * @returns {Promise<boolean>}
 */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false } = {}) {
  const text = document.createElement('p');
  text.textContent = message;
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'c-button c-button--secondary';
  cancel.textContent = cancelLabel;
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = `c-button ${danger ? 'c-button--danger' : 'c-button--primary'}`;
  ok.textContent = confirmLabel;
  const modal = openModal({ title, content: text, actions: [cancel, ok], size: 'sm' });
  cancel.addEventListener('click', () => modal.close(false));
  ok.addEventListener('click', () => modal.close(true));
  return modal.closed.then((result) => result === true);
}

/** Closes the open modal, if any (page changes, tests). */
export function closeModal() {
  current?.close();
}

// END OF FILE
