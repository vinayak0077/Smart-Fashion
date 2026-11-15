// @path: src/adapters/backend/supabase/admin-navigation.js
/**
 * Navigation menus and their items for the admin (PLAN_P8 011).
 * Reads and single-row saves go to the tables directly (RLS: content.manage writes). Reordering uses the database
 * function admin_navigation_items_reorder (one transaction, at most two levels). Merged into the `auth` repository
 * in ./index.js (P7-10).
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const MENU_COLUMNS = 'id, key, name, created_at, updated_at';
const ITEM_COLUMNS = 'id, menu_id, parent_id, label, link_url, open_in_new, sort_order, is_active, created_at, updated_at';
const ITEM_FIELDS = ['menu_id', 'parent_id', 'label', 'link_url', 'open_in_new', 'sort_order', 'is_active'];

export function createAdminNavigationRepository() {
  return {
    /** @returns {Promise<object[]>} all menus (header, footer, ...) */
    async listAdminMenus() {
      const result = await getClient().from('navigation_menus').select(MENU_COLUMNS).order('name', { ascending: true });
      return unwrapCatalog(result) ?? [];
    },

    /** Create (no id; needs key and name) or rename (id; name) a menu. */
    async saveAdminMenu(input) {
      const client = getClient();
      if (!input.id) {
        return unwrapCatalog(await client.from('navigation_menus').insert({ key: input.key, name: input.name }).select(MENU_COLUMNS).single());
      }
      const rows = unwrapCatalog(await client.from('navigation_menus').update({ name: input.name }).eq('id', input.id).select(MENU_COLUMNS));
      if (!rows || rows.length === 0) throw new AppError('NOT_FOUND');
      return rows[0];
    },

    /** @returns {Promise<object[]>} every item of one menu, including hidden ones, in order */
    async listAdminMenuItems(menuId) {
      const result = await getClient()
        .from('navigation_items')
        .select(ITEM_COLUMNS)
        .eq('menu_id', menuId)
        .order('sort_order', { ascending: true })
        .order('label', { ascending: true });
      return unwrapCatalog(result) ?? [];
    },

    /** Create (no id) or update (id) one item. Hide = save({ id, is_active: false }). */
    async saveAdminMenuItem(input) {
      const fields = {};
      for (const key of ITEM_FIELDS) if (Object.prototype.hasOwnProperty.call(input, key)) fields[key] = input[key];
      const client = getClient();
      if (!input.id) {
        if (!Number.isInteger(fields.sort_order)) {
          let scope = client.from('navigation_items').select('sort_order').eq('menu_id', fields.menu_id);
          scope = fields.parent_id ? scope.eq('parent_id', fields.parent_id) : scope.is('parent_id', null);
          const last = unwrapCatalog(await scope.order('sort_order', { ascending: false }).limit(1));
          fields.sort_order = last && last.length ? (last[0].sort_order || 0) + 1 : 0;
        }
        return unwrapCatalog(await client.from('navigation_items').insert(fields).select(ITEM_COLUMNS).single());
      }
      const rows = unwrapCatalog(await client.from('navigation_items').update(fields).eq('id', input.id).select(ITEM_COLUMNS));
      if (!rows || rows.length === 0) throw new AppError('NOT_FOUND');
      return rows[0];
    },

    /** Delete an item. Its sub-items are deleted with it (the database cascades). */
    async deleteAdminMenuItem(id) {
      const rows = unwrapCatalog(await getClient().from('navigation_items').delete().eq('id', id).select('id'));
      if (!rows || rows.length === 0) throw new AppError('NOT_FOUND');
      return { id, deleted: true };
    },

    /** @param {string} menuId @param {Array<{ id: string, parent_id?: string|null, sort_order: number }>} items @returns {Promise<number>} */
    async reorderAdminMenuItems(menuId, items) {
      return unwrapCatalog(await getClient().rpc('admin_navigation_items_reorder', { p_menu_id: menuId, p_items: items }));
    },
  };
}

// END OF FILE
