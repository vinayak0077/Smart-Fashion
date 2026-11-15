/**
 * contentService (CONTRACTS section 4 + getBanners from DECISIONS_LOG P2-6).
 *
 * Adapters return Markdown (body_md); this service renders it to safe HTML (`body_html`).
 * Public settings and navigation are cached in memory for 5 minutes per page load.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { renderMarkdown } from './product-service.js';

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

function withHtml(item) {
  return { ...item, body_html: renderMarkdown(item.body_md) };
}

function checkSlug(slug) {
  if (typeof slug !== 'string' || !SLUG.test(slug)) throw new AppError('NOT_FOUND');
}

export const contentService = {
  async getHomepageSections(opts = {}) {
    return getRepos().content.getHomepageSections(opts);
  },

  /** @returns {Promise<{ items: object[], page: number, pageCount: number, total: number }>} */
  async getArticles({ featured, page = 1 } = {}, opts = {}) {
    const safePage = Number.isInteger(page) && page >= 1 ? page : 1;
    return getRepos().content.getArticles({ featured: featured === true ? true : undefined, page: safePage }, opts);
  },

  async getArticleBySlug(slug, opts = {}) {
    checkSlug(slug);
    const article = await getRepos().content.getArticleBySlug(slug, opts);
    if (!article) throw new AppError('NOT_FOUND');
    return withHtml(article);
  },

  async getNavigation(menuKey, opts = {}) {
    if (typeof menuKey !== 'string' || !menuKey) throw new AppError('VALIDATION_FAILED', 'Unknown menu.');
    return cached(`nav:${menuKey}`, () => getRepos().content.getNavigation(menuKey, opts));
  },

  async getPage(slug, opts = {}) {
    checkSlug(slug);
    const page = await getRepos().content.getPage(slug, opts);
    if (!page) throw new AppError('NOT_FOUND');
    return withHtml(page);
  },

  async getAnnouncements(opts = {}) {
    return getRepos().content.getAnnouncements(opts);
  },

  /** Banners for a placement (for example 'home-hero'). Added in P2-6; the adapter may not offer it in other backends. */
  async getBanners(placement, opts = {}) {
    if (typeof getRepos().content.getBanners !== 'function') return [];
    return getRepos().content.getBanners(placement, opts);
  },

  /** @returns {Promise<Record<string, string|number|boolean>>} only keys marked public in the database */
  async getPublicSettings(opts = {}) {
    return cached('settings', () => getRepos().content.getPublicSettings(opts));
  },
};

/** Tests only. */
export function clearContentCacheForTests() {
  cache.clear();
}

// END OF FILE
