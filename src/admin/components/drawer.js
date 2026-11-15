// @path: src/admin/components/drawer.js
/**
 * Admin side drawer (PLAN_P7 021): a right-hand panel with a title, a scrolling body and a sticky footer for buttons.
 * Wraps the shared createDrawer() (focus trap, Escape, scroll lock, focus restore), so none of that is rebuilt here.
 * Use it for "edit this row" and "view details" panels. The server still checks every save.
 */
import { createDrawer } from '../../components/drawer.js';
import { h } from '../../core/dom.js';
import '../../styles/admin/drawer.css';

/**
 * @param {{ title: string, content?: Node|string, actions?: Node[], id?: string, onOpen?: () => void, onClose?: () => void }} options
 * @returns {{ el: HTMLElement, open: () => void, close: () => void, isOpen: () => boolean, destroy: () => void,
 *             setTitle: (text: string) => void, setBody: (node: Node|string) => void, setActions: (nodes: Node[]) => void }}
 */
export function createAdminDrawer({ title, content, actions = [], id, onOpen, onClose } = {}) {
  if (!title) throw new Error('createAdminDrawer(): a title is required');

  const titleEl = h('h2', { class: 'a-drawer__title' }, title);
  const bodyEl = h('div', { class: 'a-drawer__body' }, content ?? []);
  const footerEl = h('div', { class: 'a-drawer__footer' }, actions);
  footerEl.hidden = actions.length === 0;
  const wrapper = h('div', { class: 'a-drawer__content' }, [
    h('header', { class: 'a-drawer__header' }, titleEl),
    bodyEl,
    footerEl,
  ]);

  const drawer = createDrawer({ id, label: title, side: 'right', content: wrapper, onOpen, onClose });
  drawer.el.classList.add('a-drawer');

  return {
    el: drawer.el,
    open: drawer.open,
    close: drawer.close,
    isOpen: drawer.isOpen,
    destroy: drawer.destroy,
    setTitle(text) {
      titleEl.textContent = String(text ?? '');
      drawer.el.querySelector('.c-drawer__panel')?.setAttribute('aria-label', String(text ?? ''));
    },
    setBody(node) {
      bodyEl.replaceChildren(typeof node === 'string' ? document.createTextNode(node) : node);
    },
    setActions(nodes) {
      footerEl.replaceChildren(...nodes);
      footerEl.hidden = nodes.length === 0;
    },
  };
}

// END OF FILE
