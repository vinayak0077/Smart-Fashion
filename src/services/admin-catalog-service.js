// @path: src/services/admin-catalog-service.js
/**
 * adminCatalogService (PLAN_P8-A 012): categories and collections for the admin (permissions catalog.view / catalog.manage,
 * checked by the database). Pages call only this service.
 *   listCategories()                  -> { rows, tree, usage }   rows carry product_count and child_count; tree = buildTree(rows)
 *   listCollections()                 -> { rows }                rows carry product_count and visibility
 *   saveCategory(input)               -> saved row   input = form values + optional { id, expected_updated_at }
 *   saveCollection(input)             -> saved row
 *   setCategoryActive(id, active, expectedUpdatedAt?) / setCollectionActive(...)   archive (false) or show again (true)
 *   reorderCategories(orderedIds, parentId?)   ids of ONE sibling group in the new order (parentId = their parent, null = top level)
 *   reorderCollections(orderedIds)
 *   deleteCategory(id) / deleteCollection(id)  refused with a clear message while something still uses it
 *   getCategoryProducts(id) / getCollectionProducts(id) -> [{ id, name, slug, status }]
 *   setCategoryProducts(id, productIds) / setCollectionProducts(id, productIds)   replace the whole list (collection: manual only)
 *   searchProducts(search)            -> [{ id, name, slug, status }]
 * Rules (validation, depth, alias slugs) come from src/admin/lib; the database repeats them.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import { buildTree, toSortOrders } from '../admin/lib/category-tree.js';
import {
  deleteBlocker, isAliasSlug, validateCategory, validateCollection, visibilityOf,
} from '../admin/lib/catalog-admin-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_PRODUCTS = 500;

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function idList(ids, label = 'products') {
  if (!Array.isArray(ids)) fail({ products: `Choose ${label} from the list.` });
  const unique = [...new Set(ids)];
  if (unique.some((id) => !UUID.test(id))) fail({ products: `Choose ${label} from the list.` });
  if (unique.length > MAX_PRODUCTS) fail({ products: `At most ${MAX_PRODUCTS} products can be added at once.` });
  return unique;
}

function usageMap(usage) {
  const map = new Map();
  for (const row of usage || []) map.set(`${row.kind}:${row.id}`, row);
  return map;
}

/** Keeps the order of `ids` and drops products that no longer exist. */
async function productsInOrder(ids) {
  const found = await getRepos().auth.getAdminProductsByIds(ids);
  const byId = new Map(found.map((p) => [p.id, p]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

function requireId(id, label) {
  if (!UUID.test(id || '')) fail({ id: `Choose a ${label} first.` });
}

export const adminCatalogService = {
  async listCategories() {
    const repo = getRepos().auth;
    const [categories, usage] = await Promise.all([repo.listAdminCategories(), repo.getAdminCatalogUsage()]);
    const used = usageMap(usage);
    const rows = categories.map((row) => {
      const u = used.get(`category:${row.id}`) || {};
      return { ...row, product_count: u.product_count || 0, child_count: u.child_count || 0 };
    });
    return { rows, tree: buildTree(rows, 'name'), usage };
  },

  async listCollections() {
    const repo = getRepos().auth;
    const [collections, usage] = await Promise.all([repo.listAdminCollections(), repo.getAdminCatalogUsage()]);
    const used = usageMap(usage);
    const now = new Date();
    const rows = collections.map((row) => ({
      ...row,
      product_count: (used.get(`collection:${row.id}`) || {}).product_count || 0,
      is_alias: isAliasSlug(row.slug),
      visibility: visibilityOf(row, now),
    }));
    return { rows };
  },

  async saveCategory(input = {}) {
    const repo = getRepos().auth;
    const rows = await repo.listAdminCategories();
    const takenSlugs = rows.filter((row) => row.id !== input.id).map((row) => row.slug);
    const checked = validateCategory(input, { rows, id: input.id, takenSlugs });
    if (!checked.ok) fail(checked.errors);
    return repo.saveAdminCategory({ ...checked.value, id: input.id || undefined, expected_updated_at: input.expected_updated_at || undefined });
  },

  async saveCollection(input = {}) {
    const repo = getRepos().auth;
    const rows = await repo.listAdminCollections();
    const current = input.id ? rows.find((row) => row.id === input.id) : null;
    if (input.id && !current) throw new AppError('NOT_FOUND');
    const takenSlugs = rows.filter((row) => row.id !== input.id).map((row) => row.slug);
    const checked = validateCollection(input, { existingSlug: current ? current.slug : undefined, takenSlugs });
    if (!checked.ok) fail(checked.errors);
    return repo.saveAdminCollection({ ...checked.value, id: input.id || undefined, expected_updated_at: input.expected_updated_at || undefined });
  },

  async setCategoryActive(id, active, expectedUpdatedAt) {
    requireId(id, 'category');
    return getRepos().auth.saveAdminCategory({ id, is_active: active === true, expected_updated_at: expectedUpdatedAt || undefined });
  },

  async setCollectionActive(id, active, expectedUpdatedAt) {
    requireId(id, 'collection');
    return getRepos().auth.saveAdminCollection({ id, is_active: active === true, expected_updated_at: expectedUpdatedAt || undefined });
  },

  async reorderCategories(orderedIds, parentId = null) {
    const ids = idList(orderedIds, 'categories');
    if (parentId && !UUID.test(parentId)) fail({ parent_id: 'Choose a parent from the list.' });
    const items = toSortOrders(ids).map((item) => ({ ...item, parent_id: parentId || null }));
    return getRepos().auth.reorderAdminCategories(items);
  },

  async reorderCollections(orderedIds) {
    return getRepos().auth.reorderAdminCollections(toSortOrders(idList(orderedIds, 'collections')));
  },

  async deleteCategory(id) {
    requireId(id, 'category');
    const repo = getRepos().auth;
    const usage = (await repo.getAdminCatalogUsage()).find((row) => row.kind === 'category' && row.id === id) || {};
    const blocker = deleteBlocker({ products: usage.product_count, children: usage.child_count }, 'category');
    if (blocker) fail({}, blocker);
    return repo.deleteAdminCategory(id);
  },

  async deleteCollection(id) {
    requireId(id, 'collection');
    const repo = getRepos().auth;
    const rows = await repo.listAdminCollections();
    const current = rows.find((row) => row.id === id);
    if (!current) throw new AppError('NOT_FOUND');
    if (isAliasSlug(current.slug)) fail({}, 'This collection is used by a storefront page and cannot be deleted. Archive it instead.');
    const usage = (await repo.getAdminCatalogUsage()).find((row) => row.kind === 'collection' && row.id === id) || {};
    const blocker = deleteBlocker({ products: usage.product_count, children: 0 }, 'collection');
    if (blocker) fail({}, blocker);
    return repo.deleteAdminCollection(id);
  },

  async getCategoryProducts(id) {
    requireId(id, 'category');
    return productsInOrder(await getRepos().auth.listAdminCategoryProductIds(id));
  },

  async getCollectionProducts(id) {
    requireId(id, 'collection');
    return productsInOrder(await getRepos().auth.listAdminCollectionProductIds(id));
  },

  async setCategoryProducts(id, productIds) {
    requireId(id, 'category');
    return getRepos().auth.setAdminCategoryProducts(id, idList(productIds));
  },

  async setCollectionProducts(id, productIds) {
    requireId(id, 'collection');
    const ids = idList(productIds);
    const rows = await getRepos().auth.listAdminCollections();
    const current = rows.find((row) => row.id === id);
    if (!current) throw new AppError('NOT_FOUND');
    if (current.type !== 'manual') fail({}, 'Products are added automatically to this collection. Only hand-picked collections can be edited.');
    return getRepos().auth.setAdminCollectionProducts(id, ids);
  },

  async searchProducts(search) {
    return getRepos().auth.searchAdminProducts(sanitizeSearch(search), 20);
  },
};

// END OF FILE
