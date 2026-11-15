// @path: src/admin/components/empty-state.js
/**
 * Empty state (PLAN_P7 024): "nothing here yet" with an optional next step. Never shows fake data.
 * Uses the shared .c-state look from basics.css. Give href (link) OR onAction (button) for the action.
 */
import { h } from '../../core/dom.js';
import '../../styles/components/basics.css';
import '../../styles/admin/cards.css';

/**
 * @param {{ title: string, message?: string, actionLabel?: string, href?: string, onAction?: () => void }} options
 * @returns {HTMLElement}
 */
export function createEmptyState({ title, message, actionLabel, href, onAction } = {}) {
  if (!title) throw new Error('createEmptyState(): a title is required');
  let action = null;
  if (actionLabel && href) {
    action = h('a', { class: 'c-button c-button--secondary', href }, actionLabel);
  } else if (actionLabel && typeof onAction === 'function') {
    action = h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: onAction }, actionLabel);
  }
  return h('div', { class: 'c-state a-empty' }, [
    h('h2', { class: 'c-state__title' }, title),
    message ? h('p', { class: 'c-state__message' }, message) : null,
    action,
  ]);
}

// END OF FILE
