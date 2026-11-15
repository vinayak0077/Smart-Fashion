/**
 * toast.js (PLAN_P2 file 044): short messages that report every user-visible async action (PART 3.10).
 * Success/info/warning are polite; errors are assertive. At most 3 show at once. Pauses while hovered or focused.
 */
import { announce } from '../core/a11y.js';
import { userMessage } from '../core/errors.js';
import { icon } from './icons.js';
import '../styles/components/toast.css';

const MAX_VISIBLE = 3;
const DURATIONS = Object.freeze({ info: 5000, success: 4000, warning: 7000, error: 8000 });
const ICONS = Object.freeze({ info: 'info', success: 'check', warning: 'alert', error: 'alert' });
let region = null;

function getRegion() {
  if (region?.isConnected) return region;
  region = document.createElement('div');
  region.className = 'c-toast-region';
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', 'Notifications');
  document.body.append(region);
  return region;
}

/**
 * @param {string} message
 * @param {{ type?: 'info'|'success'|'warning'|'error', duration?: number, action?: { label: string, onClick: () => void } }} [opts]
 * @returns {{ dismiss: () => void, el: HTMLElement }}
 */
export function showToast(message, { type = 'info', duration, action } = {}) {
  const kind = DURATIONS[type] ? type : 'info';
  const host = getRegion();
  while (host.children.length >= MAX_VISIBLE) host.firstElementChild.remove();

  const el = document.createElement('div');
  el.className = `c-toast c-toast--${kind}`;

  const text = document.createElement('p');
  text.className = 'c-toast__text';
  text.textContent = String(message ?? '');
  el.append(icon(ICONS[kind]), text);

  let timer = null;
  const dismiss = () => {
    clearTimeout(timer);
    el.remove();
  };

  if (action?.label && typeof action.onClick === 'function') {
    const a = document.createElement('button');
    a.type = 'button';
    a.className = 'c-toast__action';
    a.textContent = action.label;
    a.addEventListener('click', () => {
      action.onClick();
      dismiss();
    });
    el.append(a);
  }

  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'c-toast__close';
  x.setAttribute('aria-label', 'Dismiss message');
  x.append(icon('close'));
  x.addEventListener('click', dismiss);
  el.append(x);

  const ms = Number.isFinite(duration) ? duration : DURATIONS[kind];
  const start = () => {
    clearTimeout(timer);
    if (ms > 0) timer = setTimeout(dismiss, ms);
  };
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', start);
  el.addEventListener('focusin', () => clearTimeout(timer));
  el.addEventListener('focusout', start);

  host.append(el);
  announce(String(message ?? ''), { politeness: kind === 'error' ? 'assertive' : 'polite' });
  start();
  return { dismiss, el };
}

export const toast = Object.freeze({
  show: showToast,
  success: (message, opts) => showToast(message, { ...opts, type: 'success' }),
  info: (message, opts) => showToast(message, { ...opts, type: 'info' }),
  warning: (message, opts) => showToast(message, { ...opts, type: 'warning' }),
  error: (message, opts) => showToast(message, { ...opts, type: 'error' }),
  /** Shows the safe text for ANY thrown value. Cancelled requests show nothing. */
  fromError(error, opts) {
    if (error?.details?.aborted === true) return null;
    return showToast(userMessage(error), { ...opts, type: 'error' });
  },
  clear() {
    region?.replaceChildren();
  },
});

// END OF FILE
