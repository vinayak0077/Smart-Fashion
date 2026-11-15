/**
 * Collection page entry (PLAN_P3 017): /collections/:slug and the aliases /new-arrivals, /sale, /trending, /featured.
 * For an alias, routes.config.js supplies the slug, so matchRoute() gives the same params as /collections/:slug (P3-23).
 * ASSUMED: src/services/category-service.js exports `categoryService` with getCollectionBySlug(slug) (CONTRACTS section 4).
 */
import { categoryService } from '../services/category-service.js';
import { startScopedPage } from './lib/scoped-listing-page.js';

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'collection') {
  startScopedPage({
    scopeKey: 'collection',
    loadEntity: (slug) => categoryService.getCollectionBySlug(slug),
    notFoundTitle: 'Collection not found',
    notFoundMessage: 'This collection does not exist or is no longer available.',
    failTitle: 'This collection could not load',
  });
}

// END OF FILE
