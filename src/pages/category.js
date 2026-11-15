/**
 * Category page entry (PLAN_P3 016): /category/:slug. The shared work is in lib/scoped-listing-page.js.
 * ASSUMED: src/services/category-service.js exports `categoryService` with getCategoryBySlug(slug) (CONTRACTS section 4).
 */
import { categoryService } from '../services/category-service.js';
import { startScopedPage } from './lib/scoped-listing-page.js';

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'category') {
  startScopedPage({
    scopeKey: 'category',
    loadEntity: (slug) => categoryService.getCategoryBySlug(slug),
    notFoundTitle: 'Category not found',
    notFoundMessage: 'This category does not exist or is no longer available.',
    failTitle: 'This category could not load',
  });
}

// END OF FILE
