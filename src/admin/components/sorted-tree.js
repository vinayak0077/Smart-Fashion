// @path: src/admin/components/sorted-tree.js
/**
 * sorted-tree.js (PLAN_P8-A 025, added): a two-level list with Move up / Move down buttons, used by Categories and
 * Navigation. No drag and drop on purpose: buttons work with keyboard, screen readers and phones.
 *   const tree = createSortedTree({ labelKey, getMeta, rowButtons, onMove, canManage, emptyText });
 *   layout.content.append(tree.el);  tree.render(treeRows);   // rows from buildTree(): { ...row, children: [] }
 * onMove(orderedIds, parentId) saves the new order of ONE sibling group (parentId null = top level).
 * rowButtons(row, level) -> [{ label, onClick, danger?, aria? }]. While any click runs, all buttons are disabled.
 * Failures show a toast; the page reloads its data inside onClick/onMove.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { moveId } from '../lib/category-tree.js';
import '../../styles/components/basics.css';
import '../../styles/admin/categories.css';

/**
 * @param {{ labelKey?: string, getMeta?: (row: object) => string, rowButtons?: (row: object, level: number) => Array<{ label: string, onClick: () => unknown, danger?: boolean, aria?: string }>,
 *           onMove?: (ids: string[], parentId: string|null) => Promise<unknown>, canManage?: boolean, emptyText?: string, ariaLabel?: string }} options
 */
export function createSortedTree({ labelKey = 'name', getMeta, rowButtons, onMove, canManage = true, emptyText = 'Nothing here yet.', ariaLabel = 'List' } = {}) {
  const root = h('div', { class: 'a-tree', 'aria-label': ariaLabel });

  function lock(on) {
    root.querySelectorAll('button').forEach((b) => {
      b.disabled = on || b.dataset.off === '1';
    });
  }

  async function run(work) {
    lock(true);
    try {
      await work();
    } catch (error) {
      toast.fromError(error);
    }
    lock(false);
  }

  function button(label, onClick, { danger = false, off = false, aria } = {}) {
    const b = h('button', { type: 'button', class: `c-button ${danger ? 'c-button--danger' : 'c-button--secondary'}`, 'aria-label': aria || label }, label);
    if (off) {
      b.disabled = true;
      b.dataset.off = '1';
    }
    b.addEventListener('click', () => run(onClick));
    return b;
  }

  function rowEl(row, ids, index, parentId, level) {
    const title = String(row[labelKey] ?? '');
    const buttons = [];
    if (canManage && typeof onMove === 'function') {
      buttons.push(
        button('Move up', () => onMove(moveId(ids, index, index - 1), parentId), { off: index === 0, aria: `Move ${title} up` }),
        button('Move down', () => onMove(moveId(ids, index, index + 1), parentId), { off: index === ids.length - 1, aria: `Move ${title} down` }),
      );
    }
    if (canManage && typeof rowButtons === 'function') {
      for (const spec of rowButtons(row, level)) {
        buttons.push(button(spec.label, spec.onClick, { danger: spec.danger === true, aria: spec.aria || `${spec.label}: ${title}` }));
      }
    }
    const meta = typeof getMeta === 'function' ? getMeta(row) : '';
    const info = h('div', { class: 'a-tree__info' }, [
      h('p', { class: 'a-tree__title' }, title),
      meta ? h('p', { class: 'a-tree__meta' }, meta) : null,
    ].filter(Boolean));
    return h('div', { class: `a-tree__row${row.is_active === false ? ' is-inactive' : ''}` }, [info, h('div', { class: 'a-tree__buttons' }, buttons)]);
  }

  function group(rows, parentId, level) {
    const ids = rows.map((row) => row.id);
    return h(
      'ul',
      { class: `a-tree__list a-tree__list--${level}` },
      rows.map((row, index) => {
        const kids = Array.isArray(row.children) && row.children.length > 0 ? group(row.children, row.id, level + 1) : null;
        return h('li', { class: 'a-tree__item' }, [rowEl(row, ids, index, parentId, level), kids].filter(Boolean));
      }),
    );
  }

  return {
    el: root,
    render(tree) {
      const rows = Array.isArray(tree) ? tree : [];
      root.replaceChildren(rows.length === 0 ? h('p', { class: 'a-catalog__status' }, emptyText) : group(rows, null, 1));
    },
  };
}

// END OF FILE
