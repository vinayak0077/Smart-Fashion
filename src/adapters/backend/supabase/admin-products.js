// @path: src/adapters/backend/supabase/admin-products.js
/**
 * Products for the admin (PLAN_P8-B 012).
 * Reads use the tables directly (RLS: catalog.view or catalog.manage). Every write goes through the database functions of
 * migrations 20261111000200 and 20261111000300, which do each job in one transaction with the version check (D35).
 * Merged into the `auth` repository in ./index.js (same pattern as admin-categories.js).
 * The functions return `removed_image_paths`: picture files nothing uses any more. The SERVICE deletes those files from storage
 * after the save succeeded; this adapter never touches storage.
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { unwrapCatalog } from './admin-catalog-errors.js';
import { callFunction } from './functions.js';

const PRODUCT_COLUMNS =
  'id, slug, name, short_description, description_md, status, publish_at, base_price_minor, sale_price_minor, sale_start, sale_end, ' +
  'tax_class_id, fit, fabric, care, size_guide_id, meta_title, meta_description, rating_avg, rating_count, version, created_at, updated_at';
const LIST_COLUMNS =
  'id, slug, name, status, publish_at, base_price_minor, sale_price_minor, sale_start, sale_end, tax_class_id, version, updated_at';
const SORT_FIELDS = ['name', 'base_price_minor', 'status', 'updated_at', 'created_at'];
const STATUS_FILTERS = ['draft', 'published', 'archived'];
const EXPORT_LIMIT = 5000;
const CHUNK = 100;

/** Like unwrapCatalog, but a version conflict (CONFLICT_VERSION: ...) becomes the AppError CONFLICT_VERSION. */
function unwrapProduct(result) {
  if (result?.error && /^CONFLICT_VERSION/.test(String(result.error.message || ''))) throw new AppError('CONFLICT_VERSION');
  return unwrapCatalog(result);
}

/** Removes characters that have a meaning inside a filter text. */
function cleanSearch(text) {
  return String(text || '').replace(/[,()%*\\"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export function createAdminProductsRepository() {
  return {
    /**
     * One page of the product list (deleted products are never listed).
     * @param {{ search?: string, status?: 'all'|'draft'|'published'|'archived'|'scheduled', categoryId?: string,
     *   sort?: { field?: string, direction?: 'asc'|'desc' }, page?: number, pageSize?: number }} [query]
     * @returns {Promise<{ items: object[], total: number }>} each item: the list columns, variant_count, thumb ({ path_480, alt_text } or null)
     */
    async listAdminProducts(query = {}) {
      const pageSize = Math.min(Math.max(Number(query.pageSize) || 20, 1), 100);
      const page = Math.max(Number(query.page) || 1, 1);
      const field = SORT_FIELDS.includes(query.sort?.field) ? query.sort.field : 'updated_at';
      const ascending = query.sort?.direction === 'asc';
      const byCategory = Boolean(query.categoryId);
      const select =
        `${LIST_COLUMNS}, variant_count:product_variants(count), images:product_images(path_480, alt_text, sort_order)` +
        (byCategory ? ', product_categories!inner(category_id)' : '');
      let request = getClient().from('products').select(select, { count: 'exact' }).is('deleted_at', null);
      request = request.is('product_variants.deleted_at', null);
      if (byCategory) request = request.eq('product_categories.category_id', query.categoryId);
      if (query.status === 'scheduled') request = request.eq('status', 'published').gt('publish_at', new Date().toISOString());
      else if (STATUS_FILTERS.includes(query.status)) request = request.eq('status', query.status);
      const search = cleanSearch(query.search);
      if (search) request = request.or(`name.ilike.%${search}%,slug.ilike.%${search}%`);
      request = request
        .order(field, { ascending })
        .order('id', { ascending: true })
        .order('sort_order', { ascending: true, referencedTable: 'product_images' })
        .limit(1, { referencedTable: 'product_images' })
        .range((page - 1) * pageSize, page * pageSize - 1);
      const result = await request;
      const rows = unwrapCatalog(result) ?? [];
      const items = rows.map((row) => {
        const { variant_count: counted, images, ...rest } = row;
        delete rest.product_categories;
        const first = Array.isArray(images) && images.length ? images[0] : null;
        return {
          ...rest,
          variant_count: Array.isArray(counted) && counted.length ? counted[0].count : 0,
          thumb: first ? { path_480: first.path_480, alt_text: first.alt_text } : null,
        };
      });
      return { items, total: result.count ?? items.length };
    },

    /**
     * Everything the edit form needs for one product.
     * @returns {Promise<{ product: object, colors: object[], variants: object[], images: object[], category_ids: string[],
     *   collection_ids: string[], related_ids: string[], faqs: object[] }>}
     * variants carry color_slug and stock ({ on_hand, reserved, low_stock_threshold } or null when the person may not see stock).
     * @throws {AppError} NOT_FOUND
     */
    async getAdminProduct(id) {
      const client = getClient();
      const found = unwrapCatalog(await client.from('products').select(PRODUCT_COLUMNS).eq('id', id).is('deleted_at', null).limit(1));
      if (!found || found.length === 0) throw new AppError('NOT_FOUND');
      const [colors, variants, images, categories, collections, related, faqs] = await Promise.all([
        client.from('product_colors').select('id, slug, name, swatch_hex, sort_order, is_active').eq('product_id', id).order('sort_order'),
        client
          .from('product_variants')
          .select('id, color_id, sku, size, price_override_minor, weight_grams, sort_order, is_active, inventory(on_hand, reserved, low_stock_threshold)')
          .eq('product_id', id)
          .is('deleted_at', null)
          .order('sort_order'),
        client
          .from('product_images')
          .select('id, color_id, path_480, path_960, path_1600, width, height, alt_text, sort_order')
          .eq('product_id', id)
          .order('sort_order'),
        client.from('product_categories').select('category_id').eq('product_id', id),
        client.from('collection_products').select('collection_id, collections!inner(type)').eq('product_id', id).eq('collections.type', 'manual'),
        client.from('related_products').select('related_product_id').eq('product_id', id).order('sort_order'),
        client.from('faqs').select('id, question, answer_md, is_published, sort_order').eq('product_id', id).order('sort_order'),
      ]);
      const colorRows = unwrapCatalog(colors) ?? [];
      const slugById = new Map(colorRows.map((c) => [c.id, c.slug]));
      return {
        product: found[0],
        colors: colorRows,
        variants: (unwrapCatalog(variants) ?? []).map(({ inventory, ...v }) => ({
          ...v,
          color_slug: slugById.get(v.color_id) ?? null,
          stock: inventory ?? null,
        })),
        images: (unwrapCatalog(images) ?? []).map((i) => ({ ...i, color_slug: i.color_id ? slugById.get(i.color_id) ?? null : null })),
        category_ids: (unwrapCatalog(categories) ?? []).map((r) => r.category_id),
        collection_ids: (unwrapCatalog(collections) ?? []).map((r) => r.collection_id),
        related_ids: (unwrapCatalog(related) ?? []).map((r) => r.related_product_id),
        faqs: unwrapCatalog(faqs) ?? [],
      };
    },

    /**
     * Create (no id) or update (id + expected_version). See the payload layout in migration 20261111000200.
     * @returns {Promise<{ id: string, version: number, updated_at: string, created: boolean, removed_image_paths: string[], variants: Array<{ sku: string, id: string }> }>}
     * @throws {AppError} CONFLICT_VERSION when someone saved the product after it was loaded
     */
    async saveAdminProduct(payload) {
      return unwrapProduct(await getClient().rpc('admin_product_save', { p_payload: payload }));
    },

    /** @returns {Promise<{ id: string, slug: string }>} the new draft copy */
    async duplicateAdminProduct(id) {
      return unwrapProduct(await getClient().rpc('admin_product_duplicate', { p_id: id }));
    },

    /** Archive = 'archived', restore = 'draft', publish = 'published'. @returns {Promise<{ id: string, status: string, version: number }>} */
    async setAdminProductStatus(id, status, expectedVersion = null) {
      return unwrapProduct(
        await getClient().rpc('admin_product_set_status', { p_id: id, p_status: status, p_expected_version: expectedVersion }),
      );
    },

    /** @returns {Promise<{ id: string, deleted: boolean, mode: 'hard'|'soft', removed_image_paths: string[] }>} refused (VALIDATION_FAILED) with order history */
    async deleteAdminProduct(id, expectedVersion = null) {
      return unwrapProduct(await getClient().rpc('admin_product_delete', { p_id: id, p_expected_version: expectedVersion }));
    },

    /** @returns {Promise<{ action: string, updated: number, removed_image_paths: string[] }>} all or nothing, at most 200 products */
    async bulkAdminProducts(ids, action, params = {}) {
      return unwrapProduct(await getClient().rpc('admin_products_bulk', { p_ids: ids, p_action: action, p_params: params }));
    },

    /** Commit step of the CSV import. @param {object[]} rows from rowsFromCsv() @returns {Promise<{ ok: boolean, errors: object[], products: number, variants: number }>} */
    async importAdminProducts(rows) {
      return unwrapProduct(await getClient().rpc('admin_products_import_commit', { p_rows: rows }));
    },

    /**
     * Products in the shape product-csv.js exportCsv() expects (one entry per product, with its variants).
     * @param {{ status?: string, categoryId?: string, search?: string }} [filter]
     * @returns {Promise<Array<{ slug: string, name: string, category_slug: string, description_md: string|null, base_price_minor: number,
     *   sale_price_minor: number|null, sale_start: string|null, sale_end: string|null, tax_class_code: string|null, fit: string|null,
     *   status: string, variants: Array<{ color: string, size: string, sku: string, on_hand: number }> }>>}
     */
    async exportAdminProducts(filter = {}) {
      const client = getClient();
      const byCategory = Boolean(filter.categoryId);
      let request = client
        .from('products')
        .select(
          'id, slug, name, description_md, status, publish_at, base_price_minor, sale_price_minor, sale_start, sale_end, fit, ' +
            'tax_class:tax_classes(code), cats:product_categories(category:categories(slug))' +
            (byCategory ? ', filter_cat:product_categories!inner(category_id)' : ''),
        )
        .is('deleted_at', null);
      if (byCategory) request = request.eq('filter_cat.category_id', filter.categoryId);
      if (STATUS_FILTERS.includes(filter.status)) request = request.eq('status', filter.status);
      const search = cleanSearch(filter.search);
      if (search) request = request.or(`name.ilike.%${search}%,slug.ilike.%${search}%`);
      const products = unwrapCatalog(await request.order('name', { ascending: true }).limit(EXPORT_LIMIT)) ?? [];
      if (products.length === 0) return [];

      const colorName = new Map();
      const variantsByProduct = new Map();
      for (const ids of chunks(products.map((p) => p.id), CHUNK)) {
        const [colors, variants] = await Promise.all([
          client.from('product_colors').select('id, name').in('product_id', ids),
          client
            .from('product_variants')
            .select('product_id, color_id, sku, size, sort_order, inventory(on_hand)')
            .in('product_id', ids)
            .is('deleted_at', null)
            .order('sort_order'),
        ]);
        for (const c of unwrapCatalog(colors) ?? []) colorName.set(c.id, c.name);
        for (const v of unwrapCatalog(variants) ?? []) {
          if (!variantsByProduct.has(v.product_id)) variantsByProduct.set(v.product_id, []);
          variantsByProduct.get(v.product_id).push({
            color: colorName.get(v.color_id) ?? '',
            size: v.size,
            sku: v.sku,
            on_hand: v.inventory?.on_hand ?? 0,
          });
        }
      }
      return products.map((p) => ({
        slug: p.slug,
        name: p.name,
        category_slug: p.cats?.[0]?.category?.slug ?? '',
        description_md: p.description_md,
        base_price_minor: p.base_price_minor,
        sale_price_minor: p.sale_price_minor,
        sale_start: p.sale_start,
        sale_end: p.sale_end,
        tax_class_code: p.tax_class?.code ?? null,
        fit: p.fit,
        status: p.status,
        variants: variantsByProduct.get(p.id) ?? [],
      }));
    },

    /**
     * CSV check step: sends the file text to the Edge Function csv-import-validate (it writes nothing).
     * ASSUMPTION (not yet checked against the function's index.ts): the request body is { csv: text }.
     * @returns {Promise<{ ok: boolean, rows_read: number, products: number, variants: number, errors: object[], warnings: object[], truncated: boolean, preview: object[] }>}
     */
    async previewAdminProductImport(text) {
      const answer = await callFunction('csv-import-validate', { csv: text });
      return answer && typeof answer === 'object' && answer.result ? answer.result : answer;
    },

    /** @returns {Promise<Array<{ id: string, code: string, name: string, rate_bp: number, is_active: boolean }>>} for the tax class choice */
    async listAdminTaxClasses() {
      const result = await getClient().from('tax_classes').select('id, code, name, rate_bp, is_active').order('name', { ascending: true });
      return unwrapCatalog(result) ?? [];
    },

    /** @returns {Promise<Array<{ id: string, name: string }>>} for the size guide choice */
    async listAdminSizeGuides() {
      const result = await getClient().from('size_guides').select('id, name').order('name', { ascending: true });
      return unwrapCatalog(result) ?? [];
    },
  };
}

// END OF FILE
