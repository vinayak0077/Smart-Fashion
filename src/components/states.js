/**
 * states.js (PLAN_P2 file 052): the three states every data region needs (PART 3.12): empty, error and loading skeleton.
 * Styles live in basics.css (.c-state, .c-skeleton). Never show a blank area while data loads or after it fails.
 */
import { h } from '../core/dom.js';
import { userMessage } from '../core/errors.js';
import '../styles/components/basics.css';

function action(spec) {
  if (!spec?.label) return null;
  if (spec.href) return h('a', { class: 'c-button c-button--primary', href: spec.href }, spec.label);
  if (typeof spec.onClick !== 'function') return null;
  const button = h('button', { class: 'c-button c-button--primary', type: 'button' }, spec.label);
  button.addEventListener('click', spec.onClick);
  return button;
}

/**
 * Nothing to show (empty cart, no orders, no results).
 * @param {{ title: string, message?: string, action?: { label: string, href?: string, onClick?: () => void } }} options
 */
export function emptyState({ title, message, action: act } = {}) {
  return h('section', { class: 'c-state c-state--empty', 'aria-label': title }, [
    h('h2', { class: 'c-state__title' }, title),
    message ? h('p', { class: 'c-state__message' }, message) : null,
    action(act),
  ]);
}

/**
 * Something failed. Pass the caught error: only safe text is ever shown (errors.js userMessage).
 * @param {{ error?: unknown, title?: string, message?: string, onRetry?: () => void }} [options]
 */
export function errorState({ error, title = 'Something went wrong', message, onRetry } = {}) {
  const text = message ?? (error === undefined ? 'Please try again.' : userMessage(error));
  return h('section', { class: 'c-state c-state--error', role: 'alert' }, [
    h('h2', { class: 'c-state__title' }, title),
    h('p', { class: 'c-state__message' }, text),
    typeof onRetry === 'function' ? action({ label: 'Try again', onClick: onRetry }) : null,
  ]);
}

/**
 * Loading placeholder. The wrapper says "loading" to screen readers; the grey shapes are hidden from them.
 * @param {{ kind?: 'text'|'block'|'grid', lines?: number, count?: number, label?: string }} [options]
 *   text = a few lines, block = one picture-shaped box, grid = product-card shaped boxes
 */
export function skeleton({ kind = 'text', lines = 3, count = 8, label = 'Loading' } = {}) {
  let shapes;
  if (kind === 'grid') {
    shapes = [
      h(
        'div',
        { class: 'c-skeleton-grid', 'aria-hidden': 'true' },
        Array.from({ length: count }, () =>
          h('div', {}, [h('span', { class: 'c-skeleton c-skeleton--block' }), h('span', { class: 'c-skeleton c-skeleton--text' }), h('span', { class: 'c-skeleton c-skeleton--text' })]),
        ),
      ),
    ];
  } else if (kind === 'block') {
    shapes = [h('span', { class: 'c-skeleton c-skeleton--block', 'aria-hidden': 'true' })];
  } else {
    shapes = Array.from({ length: lines }, () => h('span', { class: 'c-skeleton c-skeleton--text', 'aria-hidden': 'true' }));
  }
  return h('div', { class: 'c-skeleton-region', role: 'status', 'aria-busy': 'true' }, [h('span', { class: 'c-sr-only' }, `${label}…`), ...shapes]);
}

// END OF FILE
