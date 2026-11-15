// @path: src/adapters/backend/supabase/admin-inventory.js
/**
 * Inventory for the admin (PLAN_P8-C 006).
 * Every read and write goes through the database functions of migration 20261111000400 (they check inventory.view /
 * inventory.manage themselves, apply the stock rules and write the history row in the same step).
 * Merged into the `auth` repository in ./index.js (same pattern as admin-products.js).
 * Errors: unwrapCatalog() (./admin-catalog-errors.js) translates database messages; a stock clash (CONFLICT_VERSION) is handled here.
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const SORT_FIELDS = ['product', 'sku', 'color', 'size', 'on_hand', 'reserved', 'available', 'threshold', 'updated_at'];
const FILTERS = ['all', 'low', 'out'];
const EXPORT_LIMIT = 5000;

/** Like unwrapCatalog, but "CONFLICT_VERSION: ..." becomes the AppError CONFLICT_VERSION. */
function unwrapInventory(result) {
  if (result?.error && /^CONFLICT_VERSION/.test(String(result.error.message || ''))) throw new AppError('CONFLICT_VERSION');
  return unwrapCatalog(result);
}

/** @param {object} [query] the service query -> the JSON the database function reads */
function toListArgs(query = {}, defaults = {}) {
  return {
    search: String(query.search || '').slice(0, 80),
    filter: FILTERS.includes(query.filter) ? query.filter : 'all',
    sort: SORT_FIELDS.includes(query.sort?.field) ? query.sort.field : 'product',
    direction: query.sort?.direction === 'desc' ? 'desc' : 'asc',
    page: Math.max(Number(query.page) || 1, 1),
    page_size: Math.min(Math.max(Number(query.pageSize) || defaults.pageSize || 20, 1), defaults.maxPageSize || 100),
  };
}

export function createAdminInventoryRepository() {
  return {
    /**
     * One page of the stock list, one row per size.
     * @param {{ search?: string, filter?: 'all'|'low'|'out', sort?: { field?: string, direction?: 'asc'|'desc' }, page?: number, pageSize?: number }} [query]
     * @returns {Promise<{ total: number, counts: { all: number, low: number, out: number },
     *   rows: Array<{ variant_id: string, product_id: string, product_name: string, product_slug: string, sku: string, color: string,
     *   size: string, is_active: boolean, on_hand: number, reserved: number, available: number, low_stock_threshold: number,
     *   updated_at: string, status: 'out'|'low'|'ok' }> }>}
     */
    async listAdminInventory(query = {}) {
      const data = unwrapInventory(await getClient().rpc('admin_inventory_list', { p_query: toListArgs(query) }));
      return { total: data?.total ?? 0, counts: data?.counts ?? { all: 0, low: 0, out: 0 }, rows: data?.rows ?? [] };
    },

    /** Every row that matches the search and filter (at most 5000), same row shape as listAdminInventory. */
    async exportAdminInventory(query = {}) {
      const args = toListArgs({ ...query, page: 1, pageSize: EXPORT_LIMIT }, { pageSize: EXPORT_LIMIT, maxPageSize: EXPORT_LIMIT });
      const data = unwrapInventory(await getClient().rpc('admin_inventory_list', { p_query: args }));
      return data?.rows ?? [];
    },

    /**
     * The adjustment history of one size, newest first.
     * @returns {Promise<{ variant: { variant_id: string, product_name: string, sku: string, color: string, size: string, on_hand: number,
     *   reserved: number, available: number, low_stock_threshold: number }, total: number,
     *   rows: Array<{ id: number, delta: number, reason: string, reason_key: string, note: string|null, actor_id: string|null,
     *   actor_name: string|null, reference_type: string|null, reference_id: string|null, created_at: string }> }>}
     */
    async getAdminInventoryHistory(variantId, { page = 1, pageSize = 20 } = {}) {
      const data = unwrapInventory(
        await getClient().rpc('admin_inventory_history', { p_variant_id: variantId, p_page: page, p_page_size: pageSize }),
      );
      return { variant: data?.variant ?? null, total: data?.total ?? 0, rows: data?.rows ?? [] };
    },

    /**
     * Add, remove or set the stock of one size. The database writes the history row in the same step.
     * @param {{ variantId: string, mode: 'add'|'remove'|'set', quantity: number, reason: string, note?: string|null, expectedOnHand?: number|null }} change
     * @returns {Promise<{ variant_id: string, on_hand: number, reserved: number, available: number, delta: number, movement_id: number }>}
     * @throws {AppError} VALIDATION_FAILED (below reserved, bad number, missing note), CONFLICT_VERSION (stock changed since opened), FORBIDDEN
     */
    async adjustAdminInventory({ variantId, mode, quantity, reason, note = null, expectedOnHand = null }) {
      return unwrapInventory(
        await getClient().rpc('admin_inventory_adjust', {
          p_variant_id: variantId,
          p_mode: mode,
          p_quantity: quantity,
          p_reason: reason,
          p_note: note,
          p_expected_on_hand: expectedOnHand,
        }),
      );
    },

    /** @returns {Promise<{ variant_id: string, low_stock_threshold: number }>} 0 turns the low-stock warning off */
    async setAdminInventoryThreshold(variantId, threshold) {
      return unwrapInventory(await getClient().rpc('admin_inventory_set_threshold', { p_variant_id: variantId, p_threshold: threshold }));
    },

    /**
     * Products whose sizes ran out often.
     * @returns {Promise<Array<{ product_id: string, product_name: string, product_slug: string, stockouts: number,
     *   variants_affected: number, last_stockout_at: string, out_now: number }>>}
     */
    async listAdminInventoryStockouts({ days = 90, minCount = 2, limit = 20 } = {}) {
      const data = unwrapInventory(
        await getClient().rpc('admin_inventory_stockouts', { p_days: days, p_min_count: minCount, p_limit: limit }),
      );
      return Array.isArray(data) ? data : [];
    },
  };
}

// END OF FILE
