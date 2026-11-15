/**
 * productService (CONTRACTS section 4).
 *
 * The adapter returns Markdown (description_md); this service renders it to safe HTML
 * (marked, then the DOMPurify allowlist in dom.js) and exposes `description_html`.
 * Prices come from the database (effective price is worked out in SQL), never from JS.
 */
import { marked } from 'marked';
import { AppError } from '../core/errors.js';
import { sanitizeToFragment } from '../core/dom.js';
import { getRepos } from '../repositories/registry.js';

export const SORTS = Object.freeze(['featured', 'newest', 'price_asc', 'price_desc', 'rating']);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Markdown -> safe HTML string. Never trusts the source. */
export function renderMarkdown(md) {
  if (typeof md !== 'string' || !md.trim()) return '';
  const raw = marked.parse(md, { async: false, gfm: true, breaks: true });
  const fragment = sanitizeToFragment(String(raw));
  const box = document.createElement('div');
  box.appendChild(fragment);
  return box.innerHTML;
}

function cleanFilters(filters = {}) {
  const f = {};
  if (typeof filters.category === 'string' && filters.category) f.category = filters.category;
  if (typeof filters.collection === 'string' && filters.collection) f.collection = filters.collection;
  if (Array.isArray(filters.size) && filters.size.length) f.size = filters.size.map(String);
  if (Array.isArray(filters.color) && filters.color.length) f.color = filters.color.map(String);
  if (Array.isArray(filters.fit) && filters.fit.length) f.fit = filters.fit.map(String);
  if (Number.isSafeInteger(filters.priceMin) && filters.priceMin >= 0) f.priceMin = filters.priceMin;
  if (Number.isSafeInteger(filters.priceMax) && filters.priceMax >= 0) f.priceMax = filters.priceMax;
  if (f.priceMin !== undefined && f.priceMax !== undefined && f.priceMin > f.priceMax) {
    throw new AppError('VALIDATION_FAILED', 'The minimum price is higher than the maximum price.');
  }
  if (filters.inStock === true) f.inStock = true;
  return f;
}

function cleanPage(page) {
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

export const productService = {
  async getProductBySlug(slug, opts = {}) {
    if (typeof slug !== 'string' || !SLUG.test(slug)) throw new AppError('NOT_FOUND');
    const product = await getRepos().catalog.getProductBySlug(slug, opts);
    if (!product) throw new AppError('NOT_FOUND');
    return { ...product, description_html: renderMarkdown(product.description_md) };
  },

  /** @returns {Promise<{ items: object[], page: number, pageCount: number, total: number }>} */
  async listProducts({ filters, sort = 'featured', page = 1 } = {}, opts = {}) {
    const safeSort = SORTS.includes(sort) ? sort : 'featured';
    return getRepos().catalog.listProducts({ filters: cleanFilters(filters), sort: safeSort, page: cleanPage(page) }, opts);
  },

  /** Short or empty searches return an empty page without calling the server. */
  async search(q, { page = 1, signal } = {}) {
    const text = typeof q === 'string' ? q.trim().slice(0, 100) : '';
    if (text.length < 2) return { items: [], page: 1, pageCount: 1, total: 0 };
    return getRepos().catalog.search(text, { page: cleanPage(page), signal });
  },

  /**
   * Values the filter panel can offer (D28): sizes, colors, fits and the price range (in minor units).
   * @returns {Promise<{ sizes: string[], colors: { slug: string, name: string, swatch_hex: string|null }[], fits: string[], priceMin: number|null, priceMax: number|null }>}
   */
  async getFilterOptions(scope = {}, opts = {}) {
    const empty = { sizes: [], colors: [], fits: [], priceMin: null, priceMax: null };
    const repo = getRepos().catalog;
    if (typeof repo.getFilterOptions !== 'function') return empty;
    const clean = {};
    if (typeof scope?.category === 'string' && scope.category) clean.category = scope.category;
    if (typeof scope?.collection === 'string' && scope.collection) clean.collection = scope.collection;
    return repo.getFilterOptions(clean, opts);
  },

  async getRelated(productId, opts = {}) {
    if (typeof productId !== 'string' || !productId) return [];
    return getRepos().catalog.getRelated(productId, opts);
  },

  /**
   * Picture and product page link for cart lines.
   * @returns {Promise<Record<string, { image_url: string|null, slug: string }>>}
   */
  async getVariantDisplay(variantIds, opts = {}) {
    const ids = [...new Set((Array.isArray(variantIds) ? variantIds : []).filter((v) => typeof v === 'string' && v))];
    const repo = getRepos().catalog;
    if (ids.length === 0 || typeof repo.getVariantDisplay !== 'function') return {};
    return repo.getVariantDisplay(ids, opts);
  },

  /** @returns {Promise<Record<string, { available: number }>>} */
  async getAvailability(variantIds, opts = {}) {
    const ids = [...new Set((Array.isArray(variantIds) ? variantIds : []).filter((v) => typeof v === 'string' && v))];
    if (ids.length === 0) return {};
    return getRepos().catalog.getAvailability(ids, opts);
  },
};

// END OF FILE
