// @path: src/admin/pages/navigation.js
/**
 * Navigation (PLAN_P8-A 021): pick a menu (header, footer, ...), rename it, and manage its items: add, edit (drawer),
 * move up/down, hide or show, delete (sub-items go with it). Two levels only. Links must be a page on this site
 * (starting with /) or an https:// address. Menu keys come from the seed. Everything goes through
 * adminNavigationService; the database repeats the rules. Needs content.manage (the guard checks it).
 */
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminNavigationService } from '../../services/admin-navigation-service.js';
import { createAdminDrawer } from '../components/drawer.js';
import { confirmAction } from '../components/confirm-dialog.js';
import { createSortedTree } from '../components/sorted-tree.js';
import { parentChoices } from '../lib/category-tree.js';
import { LABEL_MAX } from '../lib/navigation-model.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/categories.css';
import '../../styles/admin/navigation.css';

const NO_PARENT = { value: '', label: 'No parent (top level)' };

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Navigation' });
  const status = h('p', { class: 'a-catalog__status', role: 'status' }, 'Loading...');
  layout.content.append(
    h('p', { class: 'a-catalog__lead' }, 'Menus appear in the shop header and footer. Each menu can have items with sub-items (two levels). Links start with / for a page on this site, or https:// for another site.'),
    status,
  );

  let menus = [];
  try {
    menus = await adminNavigationService.listMenus();
  } catch (error) {
    status.textContent = `${userMessage(error)} Reload the page to try again.`;
    return;
  }
  if (menus.length === 0) {
    status.textContent = 'No menus were found. They are created by the database seed.';
    return;
  }
  status.textContent = '';

  let menu = menus[0];
  let data = { rows: [], tree: [] };
  const drawer = createAdminDrawer({ title: 'Menu item' });

  async function loadItems() {
    try {
      data = await adminNavigationService.listItems(menu.id);
      status.textContent = '';
      tree.render(data.tree);
    } catch (error) {
      tree.render([]);
      status.textContent = `${userMessage(error)} Choose the menu again to retry.`;
    }
  }

  function openForm(row, presetParent = '') {
    const editing = Boolean(row);
    const fields = {
      label: createFormField({ label: 'Text people see', name: 'nav-label', type: 'text', required: true, maxlength: LABEL_MAX, value: row?.label || '' }),
      link_url: createFormField({ label: 'Link', name: 'nav-link', type: 'text', required: true, maxlength: 500, value: row?.link_url || '', placeholder: '/shop', hint: 'For example /shop or /collections/sale, or https://example.com' }),
      parent_id: createFormField({
        label: 'Parent item',
        name: 'nav-parent',
        as: 'select',
        options: [NO_PARENT, ...parentChoices(data.rows, row?.id).map((r) => ({ value: r.id, label: r.label }))],
        value: row?.parent_id || presetParent || '',
        hint: 'Only two levels are allowed.',
      }),
    };
    const newTab = h('input', { type: 'checkbox' });
    newTab.checked = Boolean(row?.open_in_new);
    const newTabRow = h('label', { class: 'a-catalog__check' }, [newTab, h('span', {}, 'Open in a new tab (only works for https:// links)')]);
    const message = h('p', { class: 'a-catalog__message', role: 'alert' });
    message.hidden = true;
    const form = h('form', { class: 'a-catalog__form', noValidate: true }, [...Object.values(fields).map((f) => f.el), newTabRow, message]);
    const saveBtn = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Save');
    const cancelBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Cancel');

    let busy = false;
    async function save() {
      if (busy) return;
      busy = true;
      saveBtn.disabled = true;
      message.hidden = true;
      Object.values(fields).forEach((f) => f.setError(''));
      try {
        const input = Object.fromEntries(Object.entries(fields).map(([key, f]) => [key, f.getValue()]));
        input.open_in_new = newTab.checked;
        input.is_active = row ? row.is_active !== false : true;
        if (row) input.id = row.id;
        await adminNavigationService.saveItem(menu.id, input);
        toast.success(editing ? 'Item saved.' : 'Item added.');
        drawer.close();
        await loadItems();
      } catch (error) {
        const map = error?.details?.errors ?? error?.errors ?? {};
        let marked = false;
        for (const [key, text] of Object.entries(map)) {
          if (fields[key]) {
            fields[key].setError(text);
            marked = true;
          }
        }
        message.textContent = marked ? 'Please fix the marked fields.' : userMessage(error);
        message.hidden = false;
      }
      busy = false;
      saveBtn.disabled = false;
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      save();
    });
    saveBtn.addEventListener('click', save);
    cancelBtn.addEventListener('click', () => drawer.close());

    drawer.setTitle(editing ? `Edit ${row.label}` : 'Add a menu item');
    drawer.setBody(form);
    drawer.setActions([saveBtn, cancelBtn]);
    if (!drawer.el.isConnected) document.body.append(drawer.el);
    drawer.open();
    fields.label.control.focus();
  }

  const tree = createSortedTree({
    labelKey: 'label',
    ariaLabel: 'Menu items',
    emptyText: 'This menu has no items yet. Use "Add an item" to create the first one.',
    getMeta: (row) => [row.link_url, row.open_in_new ? 'Opens in a new tab' : '', row.is_active === false ? 'Hidden' : ''].filter(Boolean).join(' · '),
    onMove: async (ids, parentId) => {
      await adminNavigationService.reorderItems(menu.id, ids, parentId);
      await loadItems();
    },
    rowButtons: (row, level) => {
      const buttons = [{ label: 'Edit', onClick: () => openForm(row) }];
      if (level === 1) buttons.push({ label: 'Add sub-item', onClick: () => openForm(null, row.id) });
      buttons.push({
        label: row.is_active === false ? 'Show' : 'Hide',
        onClick: async () => {
          await adminNavigationService.setItemActive(row.id, row.is_active === false);
          toast.success(row.is_active === false ? 'Item is visible again.' : 'Item hidden.');
          await loadItems();
        },
      });
      buttons.push({
        label: 'Delete',
        danger: true,
        onClick: async () => {
          const result = await confirmAction({
            title: 'Delete menu item',
            message: `Delete "${row.label}"? Any sub-items under it are deleted too. Use Hide if you only want it off the menu for now.`,
            confirmLabel: 'Delete',
            danger: true,
            onConfirm: () => adminNavigationService.deleteItem(row.id),
          });
          if (result.confirmed) {
            toast.success('Item deleted.');
            await loadItems();
          }
        },
      });
      return buttons;
    },
  });

  const menuField = createFormField({
    label: 'Menu',
    name: 'nav-menu',
    as: 'select',
    options: menus.map((m) => ({ value: m.id, label: `${m.name} (${m.key})` })),
    value: menu.id,
  });
  menuField.control.addEventListener('change', () => {
    menu = menus.find((m) => m.id === menuField.getValue()) || menu;
    renameField.setValue(menu.name);
    renameField.setError('');
    loadItems();
  });

  const renameField = createFormField({ label: 'Menu name', name: 'nav-menu-name', type: 'text', maxlength: LABEL_MAX, value: menu.name });
  const renameBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Save name');
  renameBtn.addEventListener('click', async () => {
    renameBtn.disabled = true;
    renameField.setError('');
    try {
      const saved = await adminNavigationService.saveMenu({ id: menu.id, name: renameField.getValue() });
      menu.name = saved?.name || renameField.getValue().trim();
      const option = [...menuField.control.options].find((o) => o.value === menu.id);
      if (option) option.textContent = `${menu.name} (${menu.key})`;
      toast.success('Menu name saved.');
    } catch (error) {
      const text = error?.details?.errors?.name ?? error?.errors?.name;
      if (text) renameField.setError(text);
      else toast.fromError(error);
    }
    renameBtn.disabled = false;
  });

  const addBtn = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Add an item');
  addBtn.addEventListener('click', () => openForm(null));

  layout.content.append(
    h('div', { class: 'a-nav__menus' }, [menuField.el, h('div', { class: 'a-nav__rename' }, [renameField.el, renameBtn])]),
    h('div', { class: 'a-catalog__toolbar' }, [addBtn]),
    tree.el,
  );
  await loadItems();
}

main();

// END OF FILE
