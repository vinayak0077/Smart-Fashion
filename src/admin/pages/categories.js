// @path: src/admin/pages/categories.js
/**
 * Categories (PLAN_P8-A 017): two-level tree. Add, edit (drawer), move up/down, archive (hide from the shop) or show
 * again, delete (only when no product or sub-category uses it). Everything goes through adminCatalogService; the
 * database repeats every rule. Edits send the updated_at they loaded; if someone saved first the person is told and
 * can reload that item (no silent overwrite). People without catalog.manage see the list but no buttons.
 */
import { createFormField } from '../../components/form-field.js';
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminCatalogService } from '../../services/admin-catalog-service.js';
import { createAdminDrawer } from '../components/drawer.js';
import { confirmAction } from '../components/confirm-dialog.js';
import { createSortedTree } from '../components/sorted-tree.js';
import { parentChoices } from '../lib/category-tree.js';
import { isVersionConflict } from '../lib/edit-conflict.js';
import { slugify } from '../lib/slug.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/categories.css';

const NO_PARENT = { value: '', label: 'No parent (top level)' };

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const canManage = (ctx.who?.permissions ?? []).includes('catalog.manage');
  const layout = mountAdminLayout({ ctx, title: 'Categories' });
  let data = { rows: [], tree: [] };

  const status = h('p', { class: 'a-catalog__status', role: 'status' });
  const drawer = createAdminDrawer({ title: 'Category' });

  function ensureMounted(d) {
    if (!d.el.isConnected) document.body.append(d.el);
  }

  async function load() {
    try {
      data = await adminCatalogService.listCategories();
      status.textContent = '';
      tree.render(data.tree);
    } catch (error) {
      tree.render([]);
      status.textContent = `${userMessage(error)} Reload the page to try again.`;
    }
  }

  function openForm(row, presetParent = '') {
    const editing = Boolean(row);
    const fields = {
      name: createFormField({ label: 'Name', name: 'category-name', type: 'text', required: true, maxlength: 120, value: row?.name || '' }),
      slug: createFormField({ label: 'Web address name (slug)', name: 'category-slug', type: 'text', maxlength: 80, value: row?.slug || '', hint: 'Part of the page address. Leave empty to make it from the name.' }),
      parent_id: createFormField({
        label: 'Parent category',
        name: 'category-parent',
        as: 'select',
        options: [NO_PARENT, ...parentChoices(data.rows, row?.id).map((r) => ({ value: r.id, label: r.name }))],
        value: row?.parent_id || presetParent || '',
        hint: 'Only two levels are allowed.',
      }),
      description: createFormField({ label: 'Description', name: 'category-description', as: 'textarea', rows: 4, maxlength: 2000, value: row?.description || '' }),
      image_path: createFormField({ label: 'Image path (optional)', name: 'category-image', type: 'text', maxlength: 500, value: row?.image_path || '', hint: 'The file path of an image already uploaded to the content-images storage, for example categories/shirts.jpg.' }),
      meta_title: createFormField({ label: 'Search title (SEO)', name: 'category-meta-title', type: 'text', maxlength: 160, value: row?.meta_title || '' }),
      meta_description: createFormField({ label: 'Search description (SEO)', name: 'category-meta-description', as: 'textarea', rows: 3, maxlength: 320, value: row?.meta_description || '' }),
    };
    let slugTouched = editing;
    fields.slug.control.addEventListener('input', () => {
      slugTouched = true;
    });
    fields.name.control.addEventListener('input', () => {
      if (!slugTouched) fields.slug.setValue(slugify(fields.name.getValue()));
    });

    const message = h('p', { class: 'a-catalog__message', role: 'alert' });
    message.hidden = true;
    const form = h('form', { class: 'a-catalog__form', noValidate: true }, [...Object.values(fields).map((f) => f.el), message]);
    const saveBtn = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Save');
    const cancelBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Cancel');
    const reloadBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Reload this category');
    reloadBtn.hidden = true;

    let busy = false;
    function showError(error) {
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
      reloadBtn.hidden = !isVersionConflict(error);
    }

    async function save() {
      if (busy) return;
      busy = true;
      saveBtn.disabled = true;
      message.hidden = true;
      Object.values(fields).forEach((f) => f.setError(''));
      try {
        const input = Object.fromEntries(Object.entries(fields).map(([key, f]) => [key, f.getValue()]));
        input.is_active = row ? row.is_active !== false : true;
        if (row) {
          input.id = row.id;
          input.expected_updated_at = row.updated_at;
        }
        await adminCatalogService.saveCategory(input);
        toast.success(editing ? 'Category saved.' : 'Category added.');
        drawer.close();
        await load();
      } catch (error) {
        showError(error);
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
    reloadBtn.addEventListener('click', async () => {
      await load();
      const fresh = data.rows.find((r) => r.id === row.id);
      if (fresh) openForm(fresh);
      else drawer.close();
    });

    drawer.setTitle(editing ? `Edit ${row.name}` : 'Add a category');
    drawer.setBody(form);
    drawer.setActions([saveBtn, cancelBtn, reloadBtn]);
    ensureMounted(drawer);
    drawer.open();
    fields.name.control.focus();
  }

  const tree = createSortedTree({
    labelKey: 'name',
    ariaLabel: 'Categories',
    canManage,
    emptyText: 'No categories yet. Use "Add a category" to create the first one.',
    getMeta: (row) => {
      const parts = [`/${row.slug}`, plural(row.product_count || 0, 'product')];
      if (row.child_count) parts.push(row.child_count === 1 ? '1 sub-category' : `${row.child_count} sub-categories`);
      if (row.is_active === false) parts.push('Archived (hidden from the shop)');
      return parts.join(' · ');
    },
    onMove: async (ids, parentId) => {
      await adminCatalogService.reorderCategories(ids, parentId);
      await load();
    },
    rowButtons: (row, level) => {
      const buttons = [{ label: 'Edit', onClick: () => openForm(row) }];
      if (level === 1) buttons.push({ label: 'Add sub-category', onClick: () => openForm(null, row.id) });
      buttons.push({
        label: row.is_active === false ? 'Show' : 'Archive',
        onClick: async () => {
          await adminCatalogService.setCategoryActive(row.id, row.is_active === false, row.updated_at);
          toast.success(row.is_active === false ? 'Category is visible again.' : 'Category archived.');
          await load();
        },
      });
      buttons.push({
        label: 'Delete',
        danger: true,
        onClick: async () => {
          const result = await confirmAction({
            title: 'Delete category',
            message: `Delete "${row.name}"? This works only when no product or sub-category uses it. Archive it instead if you only want to hide it.`,
            confirmLabel: 'Delete',
            danger: true,
            onConfirm: () => adminCatalogService.deleteCategory(row.id),
          });
          if (result.confirmed) {
            toast.success('Category deleted.');
            await load();
          }
        },
      });
      return buttons;
    },
  });

  layout.content.append(
    h('p', { class: 'a-catalog__lead' }, 'Categories group your products in the shop menu. You can nest them two levels deep. Archive a category to hide it without losing it.'),
  );
  if (canManage) {
    const add = h('button', { type: 'button', class: 'c-button c-button--primary' }, 'Add a category');
    add.addEventListener('click', () => openForm(null));
    layout.content.append(h('div', { class: 'a-catalog__toolbar' }, [add]));
  }
  layout.content.append(status, tree.el);
  status.textContent = 'Loading...';
  await load();
}

main();

// END OF FILE
