// @path: src/services/admin-product-service.js
/**
 * adminProductService (PLAN_P8-B 014): products for the admin (permissions catalog.view / catalog.manage, checked by the database).
 * Pages call only this service. Rules come from src/admin/lib (product-model, variant-model, product-images-model, product-bulk,
 * product-csv); the database repeats them.
 *   list(query)                      -> { items, total }          items carry state (draft, scheduled, live, archived) and price text
 *   getReference()                   -> { taxClasses, sizeGuides, categories, collections }   choices for the form (manual collections only)
 *   getForEdit(id)                   -> { id, version, product, form, colors, variants, images, faqs }   form values ready for the boxes
 *   save({ id?, version?, form, colors, variants, images?, faqs? })  -> { id, version, created, variants }
 *        validates everything first; throws VALIDATION_FAILED with details.errors = { product, colors, variants, images, faqs };
 *        throws CONFLICT_VERSION when someone else saved first. Picture files nothing uses any more are removed after the save.
 *   uploadImage(productKey, files)   -> { key, path_480, path_960, path_1600 }   files = { 480, 960, 1600 } WebP blobs
 *   imageUrl(path)                   -> public link
 *   duplicate(id) / archive(id, version) / restore(id, version) / publish(id, version) / remove(id, version)
 *   bulk(ids, action, params)        -> { updated, removed_image_paths }   action keys are those of product-bulk.js
 *   searchProducts(search) / getProductsByIds(ids)    for the related-products picker
 *   templateCsv() / exportCsv(filter) -> CSV text      importProducts(text) -> { ok, errors, products, variants }
 *   previewImport(text) -> { ok, rows_read, products, variants, errors, warnings, truncated, preview }   file check, writes nothing
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import { discountPercent, minorToRupees, stateOf, validateProduct, currentPriceMinor } from '../admin/lib/product-model.js';
import { toFormRow, validateColors, validateVariants } from '../admin/lib/variant-model.js';
import { MAX_IMAGES, validateImages } from '../admin/lib/product-images-model.js';
import { MAX_BULK, validateBulk } from '../admin/lib/product-bulk.js';
import { exportCsv, rowsFromCsv, templateCsv } from '../admin/lib/product-csv.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_FAQS = 20;
const QUESTION_MAX = 300;
const ANSWER_MAX = 3000;

function fail(errors, message) {
  const nested = Object.values(errors || {}).flat();
  const first = message || nested.map((e) => (typeof e === 'string' ? e : Object.values(e || {})[0])).find(Boolean) || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireId(id) {
  if (!UUID.test(id || '')) fail({}, 'Choose a product first.');
}

/** ISO time -> the text a datetime-local box wants (the browser's own time zone). */
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toForm(product, ids) {
  return {
    name: product.name,
    slug: product.slug,
    short_description: product.short_description || '',
    description_md: product.description_md || '',
    status: product.status,
    publish_at: toLocalInput(product.publish_at),
    base_price: minorToRupees(product.base_price_minor),
    sale_price: product.sale_price_minor === null || product.sale_price_minor === undefined ? '' : minorToRupees(product.sale_price_minor),
    sale_start: toLocalInput(product.sale_start),
    sale_end: toLocalInput(product.sale_end),
    tax_class_id: product.tax_class_id || '',
    fit: product.fit || '',
    fabric: product.fabric || '',
    care: product.care || '',
    size_guide_id: product.size_guide_id || '',
    meta_title: product.meta_title || '',
    meta_description: product.meta_description || '',
    category_ids: ids.category_ids,
    collection_ids: ids.collection_ids,
    related_ids: ids.related_ids,
  };
}

function checkFaqs(faqs) {
  if (faqs === undefined) return { ok: true, value: undefined, errors: [] };
  const list = Array.isArray(faqs) ? faqs : [];
  const errors = list.map(() => ({}));
  const value = list.map((f, i) => {
    const question = String(f?.question ?? '').trim();
    const answer = String(f?.answer_md ?? '').trim();
    if (!question) errors[i].question = 'Enter the question.';
    else if (question.length > QUESTION_MAX) errors[i].question = `Use at most ${QUESTION_MAX} characters.`;
    if (!answer) errors[i].answer_md = 'Enter the answer.';
    else if (answer.length > ANSWER_MAX) errors[i].answer_md = `Use at most ${ANSWER_MAX} characters.`;
    return { question, answer_md: answer, is_published: f?.is_published !== false };
  });
  const tooMany = list.length > MAX_FAQS;
  if (tooMany) errors[0] = { ...errors[0], question: `At most ${MAX_FAQS} questions.` };
  return { ok: errors.every((e) => Object.keys(e).length === 0), value, errors };
}

/** Deletes picture files after a successful change. A failure here must never undo the saved change. */
async function cleanFiles(paths) {
  const list = Array.isArray(paths) ? paths : [];
  if (list.length === 0) return;
  try {
    await getRepos().storage.removeAdminProductImages(list);
  } catch {
    // the files stay in storage; they are harmless and can be removed later
  }
}

function sanitizedQuery(query = {}) {
  return { ...query, search: sanitizeSearch(query.search || '') };
}

export const adminProductService = {
  async list(query = {}) {
    const { items, total } = await getRepos().auth.listAdminProducts(sanitizedQuery(query));
    const now = new Date();
    return {
      total,
      items: items.map((row) => ({
        ...row,
        state: stateOf(row, now),
        price_minor: currentPriceMinor(row, now),
        discount_percent: discountPercent(row, now),
      })),
    };
  },

  async getReference() {
    const repo = getRepos().auth;
    const [taxClasses, sizeGuides, categories, collections] = await Promise.all([
      repo.listAdminTaxClasses(),
      repo.listAdminSizeGuides(),
      repo.listAdminCategories(),
      repo.listAdminCollections(),
    ]);
    return {
      taxClasses: taxClasses.filter((t) => t.is_active),
      sizeGuides,
      categories: categories.filter((c) => c.is_active),
      collections: collections.filter((c) => c.type === 'manual' && c.is_active),
    };
  },

  async getForEdit(id) {
    requireId(id);
    const data = await getRepos().auth.getAdminProduct(id);
    const slugById = Object.fromEntries(data.colors.map((c) => [c.id, c.slug]));
    return {
      id: data.product.id,
      version: data.product.version,
      product: data.product,
      form: toForm(data.product, data),
      colors: data.colors.filter((c) => c.is_active),
      variants: data.variants.map((v) => ({ ...toFormRow(v, slugById), stock: v.stock })),
      images: data.images.map((i) => ({
        id: i.id, color: i.color_slug, path_480: i.path_480, path_960: i.path_960, path_1600: i.path_1600,
        width: i.width, height: i.height, alt_text: i.alt_text, sort_order: i.sort_order,
      })),
      faqs: data.faqs.map((f) => ({ question: f.question, answer_md: f.answer_md, is_published: f.is_published })),
    };
  },

  /**
   * @param {{ id?: string, version?: number, form: object, colors?: object[], variants?: object[], images?: object[], faqs?: object[] }} input
   * A part that is left out (undefined) is not changed. colors and variants go together.
   */
  async save(input = {}) {
    const { id, version, form = {} } = input;
    if (id) requireId(id);
    if (id && !Number.isInteger(version)) fail({}, 'The product version is missing. Reload the page.');
    const product = validateProduct(form, { id });
    const withVariants = input.variants !== undefined || input.colors !== undefined;
    const colors = withVariants ? validateColors(input.colors) : null;
    const colorSlugs = colors ? colors.value.map((c) => c.slug) : [];
    const variants = withVariants
      ? validateVariants(input.variants, { colorSlugs, requireOne: (form.status || 'draft') === 'published' })
      : null;
    const images = input.images !== undefined ? validateImages(input.images, { colorSlugs }) : null;
    const faqs = checkFaqs(input.faqs);

    const errors = {};
    if (!product.ok) errors.product = product.errors;
    if (colors && !colors.ok) errors.colors = colors.errors;
    if (variants && !variants.ok) errors.variants = variants.errors;
    if (images && !images.ok) errors.images = images.errors;
    if (!faqs.ok) errors.faqs = faqs.errors;
    const message = (variants && variants.message) || (images && images.message) || '';
    if (Object.keys(errors).length || message) fail(errors, message || undefined);

    const { category_ids: categoryIds, collection_ids: collectionIds, related_ids: relatedIds, ...fields } = product.value;
    const payload = {
      id: id || undefined,
      expected_version: id ? version : undefined,
      product: fields,
      category_ids: categoryIds,
      collection_ids: collectionIds,
      related_ids: relatedIds,
    };
    if (withVariants) {
      payload.colors = colors.value.map((c) => ({ slug: c.slug, name: c.name, swatch_hex: c.swatch_hex, sort_order: c.sort_order }));
      payload.variants = variants.value.map((v) => ({
        id: v.id, color_slug: v.color, size: v.size, sku: v.sku, price_override_minor: v.price_override_minor,
        weight_grams: v.weight_grams, sort_order: v.sort_order, is_active: v.is_active, opening_stock: v.opening_stock,
      }));
    }
    if (input.images !== undefined) {
      if (input.images.length > MAX_IMAGES) fail({}, `At most ${MAX_IMAGES} pictures per product.`);
      payload.images = input.images.map((img, index) => ({
        id: img.id || undefined, color_slug: img.color || null, path_480: img.path_480, path_960: img.path_960, path_1600: img.path_1600,
        width: img.width, height: img.height, alt_text: String(img.alt_text || '').trim(), sort_order: index,
      }));
    }
    if (faqs.value !== undefined) payload.faqs = faqs.value;

    const saved = await getRepos().auth.saveAdminProduct(payload);
    await cleanFiles(saved.removed_image_paths);
    return { id: saved.id, version: saved.version, created: saved.created, variants: saved.variants };
  },

  /** Uploads the three WebP sizes of one picture. productKey = the product id (or a draft key for a new product). */
  async uploadImage(productKey, files) {
    const key = (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function')
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const paths = await getRepos().storage.uploadAdminProductImage(productKey, key, files);
    return { key, ...paths };
  },

  /** Removes picture files that were uploaded but never saved with a product (the person left the page). */
  async discardUploads(paths) {
    await cleanFiles(paths);
  },

  imageUrl(path) {
    return getRepos().storage.getAdminProductImageUrl(path);
  },

  async duplicate(id) {
    requireId(id);
    return getRepos().auth.duplicateAdminProduct(id);
  },

  async archive(id, version) {
    requireId(id);
    return getRepos().auth.setAdminProductStatus(id, 'archived', Number.isInteger(version) ? version : null);
  },

  async restore(id, version) {
    requireId(id);
    return getRepos().auth.setAdminProductStatus(id, 'draft', Number.isInteger(version) ? version : null);
  },

  async publish(id, version) {
    requireId(id);
    return getRepos().auth.setAdminProductStatus(id, 'published', Number.isInteger(version) ? version : null);
  },

  /** Deletes (or hides, when the stock history still points at it). Refused with a clear message when the product has order history. */
  async remove(id, version) {
    requireId(id);
    const result = await getRepos().auth.deleteAdminProduct(id, Number.isInteger(version) ? version : null);
    await cleanFiles(result.removed_image_paths);
    return { id: result.id, mode: result.mode };
  },

  /**
   * @param {string[]} ids @param {string} action a key of BULK_ACTIONS @param {object} [params]
   * @returns {Promise<{ updated: number }>}
   */
  async bulk(ids, action, params = {}) {
    const unique = [...new Set(ids || [])];
    if (unique.some((id) => !UUID.test(id))) fail({}, 'Choose products from the list.');
    if (unique.length > MAX_BULK) fail({}, `Select at most ${MAX_BULK} products at a time.`);
    const checked = validateBulk(action, params, unique.length);
    if (!checked.ok) fail({}, checked.error);
    const v = checked.value;
    let call;
    switch (action) {
      case 'publish': call = ['publish', {}]; break;
      case 'unpublish': call = ['draft', {}]; break;
      case 'archive': call = ['archive', {}]; break;
      case 'restore': call = ['restore', {}]; break;
      case 'change_category': call = ['set_category', { category_id: v.category_id }]; break;
      case 'price_percent':
        call = ['price_change', { direction: v.percent_bp > 0 ? 'increase' : 'decrease', percent: Math.abs(v.percent_bp) / 100 }];
        break;
      case 'discount_percent':
        call = ['set_sale', { percent: v.percent_bp / 100, sale_start: v.sale_start, sale_end: v.sale_end }];
        break;
      case 'clear_discount': call = ['clear_sale', {}]; break;
      default: fail({}, 'Choose an action.');
    }
    const result = await getRepos().auth.bulkAdminProducts(unique, call[0], call[1]);
    await cleanFiles(result.removed_image_paths);
    return { updated: result.updated };
  },

  async deleteMany(ids) {
    const unique = [...new Set(ids || [])];
    if (unique.length < 1 || unique.length > MAX_BULK || unique.some((id) => !UUID.test(id))) fail({}, 'Choose products from the list.');
    const result = await getRepos().auth.bulkAdminProducts(unique, 'delete', {});
    await cleanFiles(result.removed_image_paths);
    return { updated: result.updated };
  },

  async searchProducts(search) {
    return getRepos().auth.searchAdminProducts(sanitizeSearch(search), 20);
  },

  async getProductsByIds(ids) {
    return getRepos().auth.getAdminProductsByIds((ids || []).filter((id) => UUID.test(id)));
  },

  templateCsv() {
    return templateCsv();
  },

  /** @param {{ status?: string, categoryId?: string, search?: string }} [filter] @returns {Promise<string>} CSV text */
  async exportCsv(filter = {}) {
    return exportCsv(await getRepos().auth.exportAdminProducts({ ...filter, search: sanitizeSearch(filter.search || '') }));
  },

  /** Checks a CSV file on the server (Edge Function csv-import-validate). Nothing is saved. */
  async previewImport(text) {
    const value = String(text ?? '');
    if (value.trim() === '') fail({}, 'The file is empty.');
    const check = (await getRepos().auth.previewAdminProductImport(value)) || {};
    return {
      ok: check.ok === true,
      rows_read: check.rows_read ?? 0,
      products: check.products ?? 0,
      variants: check.variants ?? 0,
      errors: Array.isArray(check.errors) ? check.errors : [],
      warnings: Array.isArray(check.warnings) ? check.warnings : [],
      truncated: check.truncated === true,
      preview: Array.isArray(check.preview) ? check.preview : [],
    };
  },

  /** Commits a CSV file that already passed the file check: every row is checked again by the database, all rows or none. */
  async importProducts(text) {
    const rows = rowsFromCsv(text);
    if (rows.length === 0) fail({}, 'The file has no product rows.');
    return getRepos().auth.importAdminProducts(rows);
  },

};

// END OF FILE
