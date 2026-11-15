// @path: src/adapters/backend/supabase/admin-settings.js
/**
 * Store settings for the admin (PLAN_P8_settings 006). Every call goes through the database functions of migration
 * 20261111001500; they check settings.manage and the second factor themselves, allow only the listed keys and repeat
 * every value rule. No secret is ever read or written here. Merged into the `auth` repository in ./index.js
 * (same pattern as admin-shipping.js). Errors: unwrapCatalog() translates the database messages.
 */
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

export function createAdminSettingsRepository() {
  return {
    /**
     * Every listed setting that exists, public and private (non-secret technical values only).
     * @returns {Promise<{ items: { key: string, scope: 'public'|'private', value: any, version: number }[] }>}
     */
    async getAdminSettings() {
      const data = unwrapCatalog(await getClient().rpc('admin_settings_list'));
      return { items: data?.items ?? [] };
    },

    /**
     * Save several settings in one all-or-nothing call.
     * changes: [{ key, value (null removes it), expected_version (null for a setting that does not exist yet) }]
     * @returns {Promise<{ saved: { key: string, scope: string, version: number | null, deleted: boolean, changed: boolean }[] }>}
     */
    async saveAdminSettings(changes) {
      const data = unwrapCatalog(await getClient().rpc('admin_settings_save', { p_changes: changes }));
      return { saved: data?.saved ?? [] };
    },
  };
}

// END OF FILE
