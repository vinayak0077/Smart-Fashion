// @path: src/adapters/backend/supabase/admin-shipping.js
/**
 * Shipping for the admin (PLAN_P8_shipping 006). Every call goes through the database functions of migration
 * 20261111001200; they check shipping.manage and the second factor themselves. No shipping price is calculated here
 * (quote_cart does that). Merged into the `auth` repository in ./index.js (same pattern as admin-coupons.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates the database messages.
 * Versions: zones and rates use the updated_at time in microseconds (they have no version column); the Cash on Delivery
 * charge uses the real settings version.
 */
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const COD_FILTERS = ['all', 'cod', 'no_cod'];

export function createAdminShippingRepository() {
  return {
    /**
     * Zones, rates and the Cash on Delivery charge in one call.
     * @returns {Promise<{ zones: object[], rates: object[], cod: { value: number, version: number } | null, pincode_total: number }>}
     * zone: id, name, states, is_default, is_active, version, pincode_count, pincode_cod_count
     * rate: id, zone_id, method, name, charge_minor, free_above_minor, estimated_min_days, estimated_max_days, is_active, version
     */
    async getAdminShipping() {
      const data = unwrapCatalog(await getClient().rpc('admin_shipping_overview'));
      return { zones: data?.zones ?? [], rates: data?.rates ?? [], cod: data?.cod ?? null, pincode_total: data?.pincode_total ?? 0 };
    },

    /** One page of PIN codes. @returns {Promise<{ total: number, rows: object[] }>} */
    async listAdminPincodes(query = {}) {
      const args = {
        search: String(query.search || '').slice(0, 80),
        zone_id: query.zoneId || null,
        cod: COD_FILTERS.includes(query.cod) ? query.cod : 'all',
        page: Math.max(Number(query.page) || 1, 1),
        page_size: Math.min(Math.max(Number(query.pageSize) || 25, 1), 100),
      };
      const data = unwrapCatalog(await getClient().rpc('admin_pincodes_list', { p_query: args }));
      return { total: data?.total ?? 0, rows: data?.rows ?? [] };
    },

    /** @returns {Promise<{ id: string, version: number, created: boolean }>} */
    async saveAdminZone({ id = null, expectedVersion = null, value }) {
      return unwrapCatalog(await getClient().rpc('admin_zone_save', { p_id: id, p_expected_version: expectedVersion, p_data: value }));
    },

    /** @returns {Promise<{ id: string, is_active: boolean, version: number, changed: boolean }>} */
    async setAdminZoneActive({ id, active, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_zone_set_active', { p_id: id, p_active: active, p_expected_version: expectedVersion }),
      );
    },

    /** Only a zone that has no PIN codes and is not the default. @returns {Promise<{ id: string, deleted: boolean }>} */
    async deleteAdminZone(id) {
      return unwrapCatalog(await getClient().rpc('admin_zone_delete', { p_id: id }));
    },

    /** @returns {Promise<{ id: string, version: number, created: boolean }>} */
    async saveAdminRate({ id = null, expectedVersion = null, value }) {
      return unwrapCatalog(await getClient().rpc('admin_rate_save', { p_id: id, p_expected_version: expectedVersion, p_data: value }));
    },

    /** @returns {Promise<{ id: string, is_active: boolean, version: number, changed: boolean }>} */
    async setAdminRateActive({ id, active, expectedVersion = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_rate_set_active', { p_id: id, p_active: active, p_expected_version: expectedVersion }),
      );
    },

    /** @returns {Promise<{ id: string, deleted: boolean }>} */
    async deleteAdminRate(id) {
      return unwrapCatalog(await getClient().rpc('admin_rate_delete', { p_id: id }));
    },

    /** Add or update many PIN codes in one zone. @returns {Promise<{ added: number, updated: number }>} */
    async saveAdminPincodes({ zoneId, rows, defaultState = null }) {
      return unwrapCatalog(
        await getClient().rpc('admin_pincodes_save', { p_zone_id: zoneId, p_rows: rows, p_default_state: defaultState }),
      );
    },

    /** action: remove | cod_on | cod_off | on | off. @returns {Promise<{ action: string, changed: number }>} */
    async setAdminPincodes({ pincodes, action }) {
      return unwrapCatalog(await getClient().rpc('admin_pincodes_set', { p_pincodes: pincodes, p_action: action }));
    },

    /** @returns {Promise<{ value: number, version: number, created: boolean }>} */
    async saveAdminCodCharge({ minor, expectedVersion = null }) {
      return unwrapCatalog(await getClient().rpc('admin_cod_charge_save', { p_minor: minor, p_expected_version: expectedVersion }));
    },
  };
}

// END OF FILE
