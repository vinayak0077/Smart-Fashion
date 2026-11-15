// @path: src/services/admin-navigation-service.js
/**
 * adminNavigationService (PLAN_P8-A 013): navigation menus and their items for the admin (permission content.manage,
 * checked by the database). Menu keys (header, footer, ...) come from the seed; the admin only renames menus.
 *   listMenus()                          -> [{ id, key, name }]
 *   saveMenu({ id, name })               -> saved menu
 *   listItems(menuId)                    -> { rows, tree }   tree = buildMenuTree(rows), two levels
 *   saveItem(menuId, input)              -> saved item   input = { label, link_url, open_in_new, parent_id, is_active, id? }
 *   setItemActive(id, active)            -> hide (false) or show (true) one item
 *   deleteItem(id)                       -> { id, deleted }   sub-items are deleted with it
 *   reorderItems(menuId, orderedIds, parentId?)   ids of ONE sibling group in the new order (parentId = their parent, null = top level)
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { buildMenuTree, LABEL_MAX, validateNavItem } from '../admin/lib/navigation-model.js';
import { toSortOrders } from '../admin/lib/category-tree.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireId(id, label) {
  if (!UUID.test(id || '')) fail({ id: `Choose ${label} first.` });
}

export const adminNavigationService = {
  async listMenus() {
    return getRepos().auth.listAdminMenus();
  },

  async saveMenu(input = {}) {
    requireId(input.id, 'a menu');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name) fail({ name: 'Enter a name.' });
    if (name.length > LABEL_MAX) fail({ name: `Use at most ${LABEL_MAX} characters.` });
    return getRepos().auth.saveAdminMenu({ id: input.id, name });
  },

  async listItems(menuId) {
    requireId(menuId, 'a menu');
    const rows = await getRepos().auth.listAdminMenuItems(menuId);
    return { rows, tree: buildMenuTree(rows) };
  },

  async saveItem(menuId, input = {}) {
    requireId(menuId, 'a menu');
    const repo = getRepos().auth;
    const rows = await repo.listAdminMenuItems(menuId);
    if (input.id && !rows.some((row) => row.id === input.id)) throw new AppError('NOT_FOUND');
    const checked = validateNavItem(input, { rows, id: input.id });
    if (!checked.ok) fail(checked.errors);
    return repo.saveAdminMenuItem({ ...checked.value, id: input.id || undefined, menu_id: menuId });
  },

  async setItemActive(id, active) {
    requireId(id, 'an item');
    return getRepos().auth.saveAdminMenuItem({ id, is_active: active === true });
  },

  async deleteItem(id) {
    requireId(id, 'an item');
    return getRepos().auth.deleteAdminMenuItem(id);
  },

  async reorderItems(menuId, orderedIds, parentId = null) {
    requireId(menuId, 'a menu');
    if (!Array.isArray(orderedIds) || orderedIds.some((id) => !UUID.test(id))) fail({ items: 'Choose items from the list.' });
    if (parentId && !UUID.test(parentId)) fail({ parent_id: 'Choose a parent from the list.' });
    const items = toSortOrders([...new Set(orderedIds)]).map((item) => ({ ...item, parent_id: parentId || null }));
    return getRepos().auth.reorderAdminMenuItems(menuId, items);
  },
};

// END OF FILE
