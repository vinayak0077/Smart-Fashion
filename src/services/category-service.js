/**
 * categoryService (CONTRACTS section 4).
 * Categories and collections change rarely, so the lists are cached in memory for 5 minutes per page load.
 * A cached list is never used after an error: errors always surface.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TTL_MS = 5 * 60 * 1000;
const cache = new Map();

async function cached(key, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

function checkSlug(slug) {
  if (typeof slug !== 'string' || !SLUG.test(slug)) throw new AppError('NOT_FOUND');
}

export const categoryService = {
  async listCategories(opts = {}) {
    return cached('categories', () => getRepos().catalog.listCategories(opts));
  },

  async getCategoryBySlug(slug, opts = {}) {
    checkSlug(slug);
    const found = await getRepos().catalog.getCategoryBySlug(slug, opts);
    if (!found) throw new AppError('NOT_FOUND');
    return found;
  },

  async listCollections(opts = {}) {
    return cached('collections', () => getRepos().catalog.listCollections(opts));
  },

  async getCollectionBySlug(slug, opts = {}) {
    checkSlug(slug);
    const found = await getRepos().catalog.getCollectionBySlug(slug, opts);
    if (!found) throw new AppError('NOT_FOUND');
    return found;
  },
};

/** Tests only. */
export function clearCategoryCacheForTests() {
  cache.clear();
}

// END OF FILE
