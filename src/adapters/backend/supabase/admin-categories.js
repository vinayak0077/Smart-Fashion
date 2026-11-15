// @path: src/adapters/backend/supabase/admin-categories.js
/**
 * Categories and collections for the admin (PLAN_P8 010).
 * Plain reads and single-row saves use the tables directly (RLS: catalog.view to read, catalog.manage to write).
 * Reorder, product assignment and delete use the database functions of migration 20261111000100, which do each job
 * in one transaction. Merged into the `auth` repository in ./index.js (same pattern as admin-staff.js, P7-10).
 * Categories and collections have no `version` column, so an edit passes the `updated_at` it loaded; if the row
 * changed meanwhile the save fails with CONFLICT_VERSION.
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';

const CATEGORY_COLUMNS =
  'id, slug, name, parent_id, description, image_path, size_guide_id, sort_order, is_active, meta_title, meta_description, created_at, updated_at';
const COLLECTION_COLUMNS =
  'id, slug, name, description, image_path, type, is_active, publish_at, sort_order, meta_title, meta_description, created_at, updated_at';
const PRODUCT_COLUMNS = 'id, name, slug, status';

const CATEGORY_FIELDS = [
  'slug', 'name', 'parent_id', 'description', 'image_path', 'size_guide_id', 'sort_order', 'is_active', 'meta_title', 'meta_description',
];
const COLLECTION_FIELDS = [
  'slug', 'name', 'description', 'image_path', 'type', 'is_active', 'publish_at', 'sort_order', 'meta_title', 'meta_description',
];

/** Keeps only the allowed fields that were actually sent. */
function pick(input, allowed) {
  const out = {};
  for (const key of allowed) if (Object.prototype.hasOwnProperty.call(input, key)) out[key] = input[key];
  return out;
}

async function nextSortOrder(table, scope) {
  const request = scope(getClient().from(table).select('sort_order').is('deleted_at', null).order('sort_order', { ascending: false }).limit(1));
  const rows = unwrapCatalog(await request);
  return rows && rows.length ? (rows[0].sort_order || 0) + 1 : 0;
}

async function saveRow(table, columns, allowed, input, scope) {
  const { id, expected_updated_at: expected } = input;
  const fields = pick(input, allowed);
  const client = getClient();
  if (!id) {
    if (!Number.isInteger(fields.sort_order)) fields.sort_order = await nextSortOrder(table, scope(fields));
    return unwrapCatalog(await client.from(table).insert(fields).select(columns).single());
  }
  let request = client.from(table).update(fields).eq('id', id);
  if (expected) request = request.eq('updated_at', expected);
  const rows = unwrapCatalog(await request.select(columns));
  if (!rows || rows.length === 0) throw new AppError(expected ? 'CONFLICT_VERSION' : 'NOT_FOUND');
  return rows[0];
}

export function createAdminCategoriesRepository() {
  return {
    /** @returns {Promise<object[]>} every category that is not deleted (archived ones included), parents first */
    async listAdminCategories() {
      const result = await getClient()
        .from('categories')
        .select(CATEGORY_COLUMNS)
        .is('deleted_at', null)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true });
      return unwrapCatalog(result) ?? [];
    },

    /** @returns {Promise<object[]>} every collection that is not deleted (archived ones included) */
    async listAdminCollections() {
      const result = await getClient()
        .from('collections')
        .select(COLLECTION_COLUMNS)
        .is('deleted_at', null)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true });
      return unwrapCatalog(result) ?? [];
    },

    /** @returns {Promise<Array<{ kind: 'category'|'collection', id: string, product_count: number, child_count: number }>>} */
    async getAdminCatalogUsage() {
      return unwrapCatalog(await getClient().rpc('admin_catalog_usage')) ?? [];
    },

    /** Create (no id) or update (id) a category. Archive = save({ id, is_active: false }). */
    async saveAdminCategory(input) {
      return saveRow('categories', CATEGORY_COLUMNS, CATEGORY_FIELDS, input, (fields) => (q) =>
        fields.parent_id ? q.eq('parent_id', fields.parent_id) : q.is('parent_id', null),
      );
    },

    /** Create (no id) or update (id) a collection. */
    async saveAdminCollection(input) {
      return saveRow('collections', COLLECTION_COLUMNS, COLLECTION_FIELDS, input, () => (q) => q);
    },

    /** @param {Array<{ id: string, parent_id?: string|null, sort_order: number }>} items @returns {Promise<number>} */
    async reorderAdminCategories(items) {
      return unwrapCatalog(await getClient().rpc('admin_categories_reorder', { p_items: items }));
    },

    /** @param {Array<{ id: string, sort_order: number }>} items @returns {Promise<number>} */
    async reorderAdminCollections(items) {
      return unwrapCatalog(await getClient().rpc('admin_collections_reorder', { p_items: items }));
    },

    /** @returns {Promise<{ id: string, deleted: boolean }>} throws VALIDATION_FAILED while products still use it */
    async deleteAdminCategory(id) {
      return unwrapCatalog(await getClient().rpc('admin_category_delete', { p_id: id }));
    },

    /** @returns {Promise<{ id: string, deleted: boolean }>} */
    async deleteAdminCollection(id) {
      return unwrapCatalog(await getClient().rpc('admin_collection_delete', { p_id: id }));
    },

    /** @returns {Promise<string[]>} ids of the products in a category */
    async listAdminCategoryProductIds(categoryId) {
      const result = await getClient().from('product_categories').select('product_id').eq('category_id', categoryId);
      return (unwrapCatalog(result) ?? []).map((row) => row.product_id);
    },

    /** @returns {Promise<string[]>} ids of the products in a collection, in their order */
    async listAdminCollectionProductIds(collectionId) {
      const result = await getClient()
        .from('collection_products')
        .select('product_id')
        .eq('collection_id', collectionId)
        .order('sort_order', { ascending: true });
      return (unwrapCatalog(result) ?? []).map((row) => row.product_id);
    },

    /** Replace the products of a category with exactly this list. */
    async setAdminCategoryProducts(categoryId, productIds) {
      return unwrapCatalog(await getClient().rpc('admin_category_products_set', { p_category_id: categoryId, p_product_ids: productIds }));
    },

    /** Replace the products of a MANUAL collection with exactly this list, in this order. */
    async setAdminCollectionProducts(collectionId, productIds) {
      return unwrapCatalog(await getClient().rpc('admin_collection_products_set', { p_collection_id: collectionId, p_product_ids: productIds }));
    },

    /** Find products by name for the picker. @param {string} search already cleaned by the service */
    async searchAdminProducts(search, limit = 20) {
      let request = getClient().from('products').select(PRODUCT_COLUMNS).is('deleted_at', null);
      if (search) request = request.ilike('name', `%${search}%`);
      const result = await request.order('name', { ascending: true }).limit(limit);
      return unwrapCatalog(result) ?? [];
    },

    /** @param {string[]} ids @returns {Promise<object[]>} name, slug and status of those products */
    async getAdminProductsByIds(ids) {
      if (!ids || ids.length === 0) return [];
      const result = await getClient().from('products').select(PRODUCT_COLUMNS).in('id', ids);
      return unwrapCatalog(result) ?? [];
    },
  };
}

// END OF FILE
