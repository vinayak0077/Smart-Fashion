/**
 * Home sections registry (PLAN_P3 005, PART 5.1 "modular sections").
 *
 * The homepage is an ordered list of homepage_sections rows: { id?, type, config }. Each type below is an
 * independent entry { check(config) -> string[] of problems, render(config, deps) -> Promise<HTMLElement|null> }.
 * Adding a type means adding one entry here; no other section is touched.
 *
 * A row with a problem is skipped (never half-drawn) and reported in `problems`, so one bad admin entry
 * cannot break the page. A section whose data cannot be loaded is also skipped and reported.
 *
 * Services are INJECTED through `deps` (nothing here imports a backend), so this file stays testable:
 *   deps = { contentService, productService, isWished?(productId) -> boolean,
 *            onWishlistToggle?(product, button) }
 * Product lists come from productService.listProducts only (never hardcoded). Text goes in with h()/textContent.
 * Section layout CSS lives in src/styles/pages/home.css (plan 007); component CSS: hero.css, editorial-feed.css.
 */
import { h } from '../core/dom.js';
import { buildPath } from '../core/router.js';
import { orderArticles, renderEditorialFeed } from './editorial-feed.js';
import { renderHero, safeHeroLink } from './hero.js';
import { productCard } from './product-card.js';

export const SECTION_TYPES = Object.freeze(['hero', 'exploring', 'featured_collection', 'banner', 'new_arrivals']);

const DEFAULT_PRODUCT_LIMIT = 4;
const MAX_PRODUCT_LIMIT = 12;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function limitProblem(config, max) {
  if (config.limit === undefined || config.limit === null) return [];
  return Number.isInteger(config.limit) && config.limit >= 1 && config.limit <= max
    ? []
    : [`limit must be a whole number from 1 to ${max}`];
}

function limitOf(config, fallback, max) {
  return Number.isInteger(config.limit) && config.limit >= 1 && config.limit <= max ? config.limit : fallback;
}

function ctaProblems(config) {
  const label = text(config.cta_label);
  const url = text(config.cta_url);
  if (!label && !url) return [];
  if (!label || !url) return ['cta_label and cta_url must be given together'];
  return safeHeroLink(url) ? [] : ['cta_url must be a site path like /shop or an https link'];
}

function collectionPath(slug) {
  try {
    return buildPath('collection', { slug });
  } catch {
    return `/collections/${encodeURIComponent(slug)}`;
  }
}

/** A heading row plus an optional "View all" link, shared by the two product sections. */
function sectionHead(titleId, heading, viewAllUrl) {
  return h('div', { class: 'c-home-section__head' }, [
    h('h2', { class: 'c-home-section__heading', id: titleId }, heading),
    viewAllUrl ? h('a', { class: 'c-home-section__all', href: viewAllUrl }, 'View all') : null,
  ]);
}

function productSection({ id, heading, viewAllUrl, items, deps }) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const titleId = `home-${id}-heading`;
  const wishable = typeof deps.onWishlistToggle === 'function';
  const cards = [];
  for (const product of items) {
    try {
      cards.push(
        h('li', { class: 'c-home-products__item' }, [
          productCard(product, {
            wished: typeof deps.isWished === 'function' ? Boolean(deps.isWished(product.id)) : false,
            onWishlistToggle: wishable ? deps.onWishlistToggle : undefined,
          }),
        ]),
      );
    } catch {
      /* a product without a slug or name is left out rather than breaking the section */
    }
  }
  if (cards.length === 0) return null;
  return h('section', { class: 'c-home-section c-home-products', 'aria-labelledby': titleId }, [
    sectionHead(titleId, heading, viewAllUrl),
    h('ul', { class: 'c-home-products__grid' }, cards),
  ]);
}

const REGISTRY = {
  hero: {
    // Every hero field is optional (defaults apply), so only the shape is checked.
    check(config) {
      const problems = [];
      if (config.images !== undefined && !isPlainObject(config.images)) problems.push('images must be an object');
      return [...problems, ...ctaProblems(config)];
    },
    async render(config) {
      return renderHero(config);
    },
  },

  exploring: {
    check(config) {
      return limitProblem(config, 8);
    },
    async render(config, deps) {
      const result = await deps.contentService.getArticles({});
      const articles = Array.isArray(result) ? result : Array.isArray(result?.items) ? result.items : [];
      // Order first (featured_rank, then newest), then cap, so a featured article is never cut by the limit.
      return renderEditorialFeed({
        heading: text(config.heading) || 'Exploring',
        articles: orderArticles(articles).slice(0, limitOf(config, 8, 8)),
      });
    },
  },

  featured_collection: {
    check(config) {
      const problems = [];
      if (!text(config.slug)) problems.push('slug (the collection) is required');
      return [...problems, ...limitProblem(config, MAX_PRODUCT_LIMIT)];
    },
    async render(config, deps) {
      const slug = text(config.slug);
      const result = await deps.productService.listProducts({
        filters: { collection: slug },
        sort: 'featured',
        page: 1,
      });
      const items = (result?.items ?? []).slice(0, limitOf(config, DEFAULT_PRODUCT_LIMIT, MAX_PRODUCT_LIMIT));
      return productSection({
        id: `collection-${slug}`.replace(/[^a-z0-9-]/gi, '-'),
        heading: text(config.heading) || 'Featured',
        viewAllUrl: collectionPath(slug),
        items,
        deps,
      });
    },
  },

  banner: {
    check(config) {
      const problems = [];
      if (!text(config.image_url) && !text(config.heading)) problems.push('a banner needs an image_url or a heading');
      return [...problems, ...ctaProblems(config)];
    },
    async render(config) {
      const heading = text(config.heading);
      const body = text(config.text);
      const ctaUrl = safeHeroLink(config.cta_url);
      const ctaLabel = text(config.cta_label);
      const image = text(config.image_url);
      return h('section', { class: ['c-home-section', 'c-home-banner', !image && 'c-home-banner--text-only'], 'aria-label': heading || 'Banner' }, [
        image
          ? h('img', {
              class: 'c-home-banner__image',
              src: image,
              alt: text(config.image_alt),
              loading: 'lazy',
              decoding: 'async',
            })
          : null,
        h('div', { class: 'c-home-banner__content' }, [
          heading ? h('h2', { class: 'c-home-banner__title' }, heading) : null,
          body ? h('p', { class: 'c-home-banner__text' }, body) : null,
          ctaLabel && ctaUrl
            ? h(
                'a',
                {
                  class: 'c-home-banner__cta',
                  href: ctaUrl,
                  rel: /^https:/i.test(ctaUrl) ? 'noopener noreferrer' : undefined,
                },
                ctaLabel,
              )
            : null,
        ]),
      ]);
    },
  },

  new_arrivals: {
    check(config) {
      return limitProblem(config, MAX_PRODUCT_LIMIT);
    },
    async render(config, deps) {
      const result = await deps.productService.listProducts({ sort: 'newest', page: 1 });
      const items = (result?.items ?? []).slice(0, limitOf(config, DEFAULT_PRODUCT_LIMIT, MAX_PRODUCT_LIMIT));
      return productSection({
        id: 'new-arrivals',
        heading: text(config.heading) || 'New arrivals',
        viewAllUrl: '/new-arrivals',
        items,
        deps,
      });
    },
  },
};

/**
 * Checks a section's config without drawing it.
 * @param {string} type
 * @param {unknown} config
 * @returns {string[]} problems; an empty list means the config is usable
 */
export function checkSectionConfig(type, config) {
  const entry = Object.hasOwn(REGISTRY, type) ? REGISTRY[type] : null;
  if (!entry) return [`unknown section type "${String(type)}"`];
  if (config !== undefined && config !== null && !isPlainObject(config)) return ['config must be an object'];
  return entry.check(config ?? {});
}

/**
 * Draws one section.
 * @param {{ id?: string, type: string, config?: object }} row
 * @param {object} deps services (see the top of this file)
 * @returns {Promise<{ el: HTMLElement|null, problem: string|null }>} el is null when skipped (problem says why, or
 *   null when the section simply has nothing to show, such as an empty collection)
 */
export async function renderHomeSection(row, deps = {}) {
  const label = `${row?.type ?? 'section'}${row?.id ? ` (${row.id})` : ''}`;
  if (!isPlainObject(row) || typeof row.type !== 'string') return { el: null, problem: `${label}: not a section` };
  const problems = checkSectionConfig(row.type, row.config);
  if (problems.length) return { el: null, problem: `${label}: ${problems.join('; ')}` };
  try {
    const el = await REGISTRY[row.type].render(row.config ?? {}, deps);
    return { el: el ?? null, problem: null };
  } catch (error) {
    const reason = error && typeof error.message === 'string' ? error.message : 'could not load';
    return { el: null, problem: `${label}: ${reason}` };
  }
}

/**
 * Draws all sections, in the order given. Sections load in parallel; a failing one is skipped.
 * @param {object[]} rows rows from contentService.getHomepageSections()
 * @param {object} deps
 * @returns {Promise<{ elements: HTMLElement[], problems: string[] }>}
 */
export async function renderHomeSections(rows, deps = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const results = await Promise.all(list.map((row) => renderHomeSection(row, deps)));
  return {
    elements: results.map((r) => r.el).filter(Boolean),
    problems: results.map((r) => r.problem).filter(Boolean),
  };
}

// END OF FILE
