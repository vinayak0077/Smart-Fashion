/**
 * listing.js (PLAN_P3 file 014): the ONE module behind /shop, /category/:slug, /collections/:slug and /search.
 * It owns: reading filters from the URL, fetching pages (old requests are cancelled), the product grid,
 * "load more", loading / empty / error states, wishlist hearts and quick add.
 * The pages (shop.js, category.js, ...) only choose the scope and draw their own heading.
 *
 *   const listing = createListing({ root, sidebar, scope: { category: 'shirts' } });
 *   const search  = createListing({ root, mode: 'search' });          // reads ?q=, no filters, no sort
 *
 * Styles: src/styles/pages/listing.css (item 019), imported by main.css in item 033.
 *
 * URL: see listing-state.js. Filter and sort changes add a history entry (Back works); "load more" only
 * rewrites ?page= so a refresh or a shared link shows the same products.
 */
import { createFilterPanel, createResponsiveFilters } from '../../components/filter-panel.js';
import { createListingToolbar } from '../../components/listing-toolbar.js';
import { createLoadMore } from '../../components/pagination.js';
import { setWished, productCard } from '../../components/product-card.js';
import { openQuickAdd, quickAddButton } from '../../components/quick-add.js';
import { emptyState, errorState, skeleton } from '../../components/states.js';
import { toast } from '../../components/toast.js';
import { h, replaceContent } from '../../core/dom.js';
import { cartService } from '../../services/cart-service.js';
import { productService } from '../../services/product-service.js';
import { wishlistService } from '../../services/wishlist-service.js';
import {
  buildQueryString,
  clearFilters,
  countActiveFilters,
  hasActiveFilters,
  parseListingState,
  toServiceQuery,
  withFilters,
  withSort,
} from './listing-state.js';

/** Heart button on a card: toggles the wishlist, then syncs the button from the service (same as the home page). */
async function onWishlistToggle(product, button) {
  button.disabled = true;
  try {
    await wishlistService.toggle(product.id);
    setWished(button, product, wishlistService.has(product.id));
  } catch (error) {
    toast.fromError(error);
  } finally {
    button.disabled = false;
  }
}

function openQuick(product) {
  openQuickAdd({
    product,
    loadProduct: () => productService.getProductBySlug(product.slug),
    loadAvailability: (ids) => productService.getAvailability(ids),
    addToCart: (variantId, qty) => cartService.add(variantId, qty),
    onAdded: () => toast.success('Added to cart'),
  });
}

function cardItem(product) {
  const children = [productCard(product, { wished: wishlistService.has(product.id), onWishlistToggle })];
  if (product.in_stock !== false) children.push(quickAddButton(product, openQuick));
  return h('li', { class: 'c-listing__item' }, children);
}

/**
 * @param {{ root: HTMLElement, sidebar?: HTMLElement|null, scope?: { category?: string, collection?: string },
 *           mode?: 'browse'|'search', renderEmpty?: (ctx: { state: object, hasFilters: boolean }) => Node|null,
 *           onLoaded?: (result: { total: number, shown: number, state: object }) => void }} config
 */
export function createListing({ root, sidebar = null, scope = {}, mode = 'browse', renderEmpty, onLoaded } = {}) {
  if (!root) throw new Error('createListing(): a root element is required');
  const isSearch = mode === 'search';
  const useFilters = !isSearch && Boolean(sidebar);

  let state = parseListingState(window.location.search);
  let runId = 0; // bumps on every fresh load; answers from older runs are ignored
  let controller = null;
  let got = 0; // pages shown so far
  let last = null; // the last page result (pageCount, total)
  let loadingMore = false;
  let destroyed = false;
  let panel = null;
  let responsive = null;

  const toolbar = createListingToolbar({
    sort: state.sort,
    showSort: !isSearch,
    showFilters: useFilters,
    onSortChange: (sort) => apply(withSort(state, sort)),
    onFilterClick: () => responsive?.open(),
  });
  const status = h('div', { class: 'c-listing__status' });
  const grid = h('ul', { class: 'c-listing__grid', role: 'list' });
  const more = createLoadMore({ onLoadMore: () => loadMore() });
  const moreBox = h('div', { class: 'c-listing__more' }, [more.el]);
  root.replaceChildren(toolbar.el, h('div', { class: 'c-listing__body' }, [status, grid, moreBox]));

  // ---------------------------------------------------------------- URL
  function writeUrl(mode2) {
    const qs = buildQueryString(state);
    const next = window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash;
    const current = window.location.pathname + window.location.search + window.location.hash;
    if (next !== current) window.history[mode2 === 'push' ? 'pushState' : 'replaceState'](window.history.state, '', next);
  }

  function syncControls() {
    toolbar.setSort(state.sort);
    toolbar.setFilterCount(countActiveFilters(state));
    panel?.setFilters(state.filters);
  }

  /** Filter, sort or clear: new state, new URL entry, fresh load from page 1. */
  function apply(next) {
    if (buildQueryString(next) === buildQueryString(state)) return;
    state = next;
    syncControls();
    writeUrl('push');
    reload();
  }

  function onPopState() {
    state = parseListingState(window.location.search);
    syncControls();
    reload();
  }

  // ---------------------------------------------------------------- data
  function fetchPage(page, signal) {
    return isSearch ? productService.search(state.q, { page, signal }) : productService.listProducts(toServiceQuery(state, scope, page), { signal });
  }

  function appendItems(items) {
    const nodes = [];
    for (const product of items) {
      try {
        nodes.push(cardItem(product));
      } catch (error) {
        console.warn('Listing: a product was skipped because it is incomplete', error);
      }
    }
    grid.append(...nodes);
    return nodes;
  }

  function updateFooter() {
    toolbar.setCount(grid.children.length, last?.total ?? 0);
    more.update({ page: got, pageCount: last?.pageCount ?? 1, total: last?.total ?? 0, shown: grid.children.length });
    moreBox.hidden = grid.children.length === 0;
    panel?.setResultCount(last?.total ?? 0);
  }

  function showLoading() {
    grid.replaceChildren();
    moreBox.hidden = true;
    replaceContent(status, skeleton({ kind: 'grid', count: 8, label: 'Loading products' }));
  }

  function showEmpty() {
    const hasFilters = hasActiveFilters(state);
    const custom = renderEmpty?.({ state, hasFilters });
    const parts = [custom ?? emptyState({
      title: isSearch ? 'No results found' : 'No products found',
      message: hasFilters ? 'Try removing some filters.' : isSearch ? 'Check the spelling or try a different word.' : 'Please check back soon.',
    })];
    if (hasFilters) {
      const button = h('button', { class: 'c-button c-button--secondary c-listing__clear', type: 'button' }, 'Clear all filters');
      button.addEventListener('click', () => apply(clearFilters(state)));
      parts.push(button);
    }
    replaceContent(status, parts);
  }

  function showError(error) {
    grid.replaceChildren();
    moreBox.hidden = true;
    toolbar.setCount(0, 0);
    replaceContent(status, errorState({ error, title: 'Products could not load', onRetry: () => reload() }));
  }

  /** Loads pages 1..state.page (so a shared ?page=3 link shows the same products), then draws them. */
  async function reload() {
    if (destroyed) return;
    runId += 1;
    const id = runId;
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    showLoading();
    toolbar.setBusy(true);
    try {
      const items = [];
      let result = null;
      let pages = 0;
      for (let page = 1; page <= state.page; page += 1) {
        result = await fetchPage(page, signal);
        if (id !== runId || signal.aborted) return;
        items.push(...result.items);
        pages = page;
        if (page >= result.pageCount) break;
      }
      last = result;
      got = pages;
      status.replaceChildren();
      grid.replaceChildren();
      appendItems(items);
      if (state.page !== got) {
        state = { ...state, page: got }; // ?page=50 on a 3-page list: show what exists and fix the URL
        writeUrl('replace');
      }
      updateFooter();
      if (grid.children.length === 0) showEmpty();
      onLoaded?.({ total: last?.total ?? 0, shown: grid.children.length, state });
    } catch (error) {
      if (id !== runId || signal.aborted) return;
      showError(error);
    } finally {
      if (id === runId) toolbar.setBusy(false);
    }
  }

  async function loadMore() {
    if (loadingMore || destroyed || !last || got >= last.pageCount) return;
    loadingMore = true;
    const id = runId;
    const signal = controller?.signal;
    more.setLoading(true);
    try {
      const result = await fetchPage(got + 1, signal);
      if (id !== runId || signal?.aborted) return;
      last = result;
      got += 1;
      const nodes = appendItems(result.items);
      state = { ...state, page: got };
      writeUrl('replace');
      updateFooter();
      nodes[0]?.querySelector('a')?.focus(); // keyboard users land on the first new product
    } catch (error) {
      if (id !== runId || signal?.aborted) return;
      toast.fromError(error);
    } finally {
      loadingMore = false;
      more.setLoading(false);
    }
  }

  // ---------------------------------------------------------------- filter options (sidebar / drawer)
  async function setupFilters() {
    if (!useFilters) return;
    try {
      const options = await productService.getFilterOptions(scope);
      if (destroyed) return;
      panel = createFilterPanel({
        options,
        filters: state.filters,
        onChange: (filters) => apply(withFilters(state, filters)),
        onClear: () => apply(clearFilters(state)),
      });
      panel.setResultCount(last?.total ?? null);
      responsive = createResponsiveFilters({ panel, sidebar });
    } catch (error) {
      // Products still work without filters, so this is not shown as an error page.
      console.warn('Listing: filter options could not load', error);
      if (toolbar.filterButton) toolbar.filterButton.hidden = true;
      sidebar.hidden = true;
    }
  }

  window.addEventListener('popstate', onPopState);
  toolbar.setFilterCount(countActiveFilters(state));
  setupFilters();
  reload();

  return {
    reload,
    getState: () => state,
    destroy() {
      destroyed = true;
      controller?.abort();
      window.removeEventListener('popstate', onPopState);
      responsive?.destroy();
    },
  };
}

// END OF FILE
