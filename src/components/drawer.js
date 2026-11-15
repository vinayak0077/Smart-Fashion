/**
 * drawer.js (PLAN_P2 file 042): a slide-in panel with a backdrop, focus trap, Escape to close, focus returned to the opener.
 * Used for the menu drawer (navbar). Also exports the shared scroll lock used by modal.js.
 */
import { getFocusable, prefersReducedMotion, rememberFocus, trapFocus } from '../core/a11y.js';
import { icon } from './icons.js';
import '../styles/components/drawer.css';

const CLOSE_DELAY_MS = 260; // a little longer than --duration-base (250ms)
let locks = 0;

export function lockScroll() {
  if (locks === 0) document.documentElement.classList.add('is-scroll-locked');
  locks += 1;
}

export function unlockScroll() {
  if (locks === 0) return;
  locks -= 1;
  if (locks === 0) document.documentElement.classList.remove('is-scroll-locked');
}

/**
 * @param {{ id?: string, label: string, side?: 'left'|'right', content?: Node, onOpen?: () => void, onClose?: () => void }} options
 * @returns {{ el: HTMLElement, open: () => void, close: () => void, isOpen: () => boolean, setContent: (node: Node) => void, destroy: () => void }}
 */
export function createDrawer({ id, label, side = 'left', content, onOpen, onClose } = {}) {
  if (!label) throw new Error('createDrawer(): a label is required');
  let open = false;
  let release = null;
  let restoreFocus = null;
  let hideTimer = null;

  const root = document.createElement('div');
  root.className = `c-drawer c-drawer--${side}`;
  root.hidden = true;
  if (id) root.id = id;

  const backdrop = document.createElement('div');
  backdrop.className = 'c-drawer__backdrop';

  const panel = document.createElement('div');
  panel.className = 'c-drawer__panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', label);

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'c-drawer__close';
  closeButton.setAttribute('aria-label', `Close ${label.toLowerCase()}`);
  closeButton.append(icon('close'));

  const body = document.createElement('div');
  body.className = 'c-drawer__body';
  if (content) body.append(content);

  panel.append(closeButton, body);
  root.append(backdrop, panel);

  function onKeydown(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  }

  function openDrawer() {
    if (open) return;
    open = true;
    clearTimeout(hideTimer);
    if (!root.isConnected) document.body.append(root);
    restoreFocus = rememberFocus();
    root.hidden = false;
    void root.offsetWidth; // let the browser see the closed state first, so the slide animates
    root.classList.add('is-open');
    lockScroll();
    release = trapFocus(panel);
    document.addEventListener('keydown', onKeydown);
    (getFocusable(panel)[0] ?? panel).focus?.();
    onOpen?.();
  }

  function close() {
    if (!open) return;
    open = false;
    root.classList.remove('is-open');
    document.removeEventListener('keydown', onKeydown);
    release?.();
    release = null;
    unlockScroll();
    const finish = () => {
      if (!open) root.hidden = true;
    };
    if (prefersReducedMotion()) finish();
    else hideTimer = setTimeout(finish, CLOSE_DELAY_MS);
    restoreFocus?.();
    restoreFocus = null;
    onClose?.();
  }

  backdrop.addEventListener('click', close);
  closeButton.addEventListener('click', close);

  return {
    el: root,
    open: openDrawer,
    close,
    isOpen: () => open,
    setContent(node) {
      body.replaceChildren(node);
    },
    destroy() {
      close();
      clearTimeout(hideTimer);
      root.remove();
    },
  };
}

// END OF FILE
