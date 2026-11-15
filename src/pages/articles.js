/**
 * Articles index entry (PLAN_P3 030): /articles. Every published story, newest first, with "Load more".
 * Filter: "All stories" or "Featured" (kept in the address as ?featured=1). Articles have no category in the data
 * (DECISIONS_LOG P3-28), so there is no category filter. Layout classes live in articles.css.
 * Data comes only from contentService.getArticles({ featured, page }) -> { items, page, pageCount, total }.
 */
import { emptyState, errorState, skeleton } from '../components/states.js';
import { toast } from '../components/toast.js';
import { announce } from '../core/a11y.js';
import { initPage } from '../core/bootstrap.js';
import { h, replaceContent } from '../core/dom.js';
import { buildPath, getQuery, setQuery } from '../core/router.js';
import { contentService } from '../services/content-service.js';
import { articleCard } from './lib/article-card.js';

async function start() {
  const state = await initPage();
  if (!state) return; // the setup screen is showing
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const root = document.getElementById('articles-root');
  const filters = document.getElementById('articles-filters');
  if (!root || !filters) return;

  let featured = getQuery().get('featured') === '1';
  let nextPage = 2;
  let token = 0; // a newer request makes older answers be ignored
  let loadingMore = false;

  function drawFilters() {
    const choice = (label, value) => {
      const button = h('button', { type: 'button', class: 'c-articles__filter', 'aria-pressed': featured === value ? 'true' : 'false' }, label);
      button.addEventListener('click', () => {
        if (featured === value) return;
        featured = value;
        setQuery({ featured: value ? '1' : null });
        drawFilters();
        loadFirst();
      });
      return button;
    };
    replaceContent(filters, choice('All stories', false), choice('Featured', true));
  }

  async function loadFirst() {
    const mine = ++token;
    nextPage = 2;
    replaceContent(root, skeleton({ kind: 'grid', count: 6, label: 'Loading stories' }));
    let result;
    try {
      result = await contentService.getArticles({ featured: featured || undefined, page: 1 });
    } catch (error) {
      if (mine !== token) return;
      replaceContent(root, errorState({ error, title: 'Stories could not be loaded', onRetry: loadFirst }));
      return;
    }
    if (mine !== token) return;

    const items = (Array.isArray(result?.items) ? result.items : []).filter((a) => a && a.slug && a.title);
    if (items.length === 0) {
      replaceContent(
        root,
        emptyState({
          title: featured ? 'No featured stories yet' : 'No stories yet',
          message: 'Please check back soon.',
          action: { label: 'Browse the shop', href: buildPath('shop') },
        }),
      );
      return;
    }

    const grid = h('div', { class: 'c-articles__grid' }, items.map(articleCard));
    const more = h('div', { class: 'c-articles__more' });
    replaceContent(root, grid, more);
    drawMore(grid, more, Number(result.page) < Number(result.pageCount));
  }

  function drawMore(grid, more, hasMore) {
    more.replaceChildren();
    if (!hasMore) return;
    const button = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Load more stories');
    button.addEventListener('click', async () => {
      if (loadingMore) return;
      loadingMore = true;
      const mine = token;
      button.disabled = true;
      button.textContent = 'Loading...';
      try {
        const result = await contentService.getArticles({ featured: featured || undefined, page: nextPage });
        if (mine !== token) return; // the filter changed meanwhile: this answer is for the old list
        const items = (Array.isArray(result?.items) ? result.items : []).filter((a) => a && a.slug && a.title);
        const before = grid.children.length;
        for (const article of items) grid.append(articleCard(article));
        nextPage += 1;
        announce(`${items.length} more stories loaded.`);
        grid.children[before]?.querySelector('a')?.focus();
        drawMore(grid, more, items.length > 0 && Number(result.page) < Number(result.pageCount));
      } catch (error) {
        button.disabled = false;
        button.textContent = 'Load more stories';
        toast.fromError(error);
      } finally {
        loadingMore = false;
      }
    });
    more.append(button);
  }

  // Back / Forward between "All" and "Featured"
  window.addEventListener('popstate', () => {
    const next = getQuery().get('featured') === '1';
    if (next === featured) return;
    featured = next;
    drawFilters();
    loadFirst();
  });

  drawFilters();
  await loadFirst();
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'articles') {
  start();
}

// END OF FILE
