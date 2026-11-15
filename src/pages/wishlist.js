/**
 * Wishlist page entry (PLAN_P4 021). wishlistService holds product ids; list() gives the product cards.
 * Sorting and filtering are display-only (pages/lib/wishlist-view.js). Prices are shown, never added up.
 * Saved products that no longer exist get a "No longer available" card. Moving to the cart uses the shared
 * quick-add chooser, so a size/colour is always picked, and the product leaves the wishlist once it is in the cart.
 */
import { initPage } from '../core/bootstrap.js';
import { announce } from '../core/a11y.js';
import { h } from '../core/dom.js';
import { isAbortError } from '../core/errors.js';
import { buildPath } from '../core/router.js';
import { createUnavailableCard, createWishlistCard } from '../components/wishlist-card.js';
import { confirmDialog } from '../components/modal.js';
import { openQuickAdd } from '../components/quick-add.js';
import { emptyState, errorState, skeleton } from '../components/states.js';
import { toast } from '../components/toast.js';
import { cartService } from '../services/cart-service.js';
import { productService } from '../services/product-service.js';
import { wishlistService } from '../services/wishlist-service.js';
import { applyView, cleanSort, hasActiveFilters, missingIds } from './lib/wishlist-view.js';
import '../styles/pages/wishlist.css';

const SORT_LABELS = { recent: 'Recently added', price_asc: 'Price: low to high', price_desc: 'Price: high to low' };

/** Rupees typed by the person -> paise, or null when empty or not a number. */
function rupeesToMinor(text) {
  const n = Number(String(text ?? '').trim());
  return String(text ?? '').trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

async function start() {
  const state = await initPage();
  if (!state) return; // the setup screen is showing
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const root = document.getElementById('wishlist-root');
  if (!root) return;

  let cards = [];
  let gone = [];
  let sort = 'recent';
  let filters = { priceMin: null, priceMax: null, inStock: false };
  let controller = null;

  async function load() {
    controller?.abort();
    controller = new AbortController();
    root.replaceChildren(skeleton({ kind: 'grid', count: 4, label: 'Loading your wishlist' }));
    try {
      cards = await wishlistService.list({ signal: controller.signal });
      gone = missingIds(wishlistService.getIds(), cards);
      draw();
    } catch (error) {
      if (isAbortError(error)) return;
      root.replaceChildren(errorState({ error, onRetry: load }));
    }
  }

  async function removeOne(productId, name) {
    try {
      await wishlistService.remove(productId);
      toast.info(name ? `${name} removed from your wishlist.` : 'Removed from your wishlist.');
    } catch (error) {
      toast.fromError(error);
    }
  }

  function moveToCart(product) {
    openQuickAdd({
      product,
      loadProduct: () => productService.getProductBySlug(product.slug),
      loadAvailability: (ids) => productService.getAvailability(ids),
      addToCart: (variantId, qty) => cartService.add(variantId, qty),
      onAdded: async () => {
        try {
          await wishlistService.remove(product.id);
          toast.success(`${product.name} moved to your cart.`, { action: { label: 'View cart', onClick: () => window.location.assign(buildPath('cart')) } });
        } catch (error) {
          toast.success(`${product.name} added to your cart.`);
          toast.fromError(error); // it is in the cart; only the wishlist change failed
        }
      },
    });
  }

  async function clearAll() {
    const ok = await confirmDialog({
      title: 'Clear your wishlist?',
      message: 'Every saved product will be removed. This cannot be undone.',
      confirmLabel: 'Clear all',
      danger: true,
    });
    if (!ok) return;
    try {
      await wishlistService.clear();
      toast.info('Your wishlist is empty.');
    } catch (error) {
      toast.fromError(error);
    }
  }

  // ---- layout built once; only the grid is redrawn so typing in a filter keeps focus ----
  const count = h('p', { class: 'c-wishlist__count', role: 'status' });
  const clearButton = h('button', { class: 'c-button c-button--secondary', type: 'button', onClick: clearAll }, 'Clear all');

  const sortSelect = h(
    'select',
    { id: 'wl-sort' },
    Object.entries(SORT_LABELS).map(([value, label]) => h('option', { value }, label)),
  );
  sortSelect.addEventListener('change', () => {
    sort = cleanSort(sortSelect.value);
    drawGrid();
  });
  const minInput = h('input', { id: 'wl-min', type: 'number', min: '0', step: '1', inputmode: 'numeric', placeholder: 'No minimum' });
  const maxInput = h('input', { id: 'wl-max', type: 'number', min: '0', step: '1', inputmode: 'numeric', placeholder: 'No maximum' });
  const stockInput = h('input', { id: 'wl-stock', type: 'checkbox' });
  const onFilter = () => {
    filters = { priceMin: rupeesToMinor(minInput.value), priceMax: rupeesToMinor(maxInput.value), inStock: stockInput.checked };
    drawGrid();
  };
  minInput.addEventListener('input', onFilter);
  maxInput.addEventListener('input', onFilter);
  stockInput.addEventListener('change', onFilter);

  const tools = h('div', { class: 'c-wishlist__tools' }, [
    h('div', { class: 'c-wishlist__field' }, [h('label', { for: 'wl-sort' }, 'Sort by'), sortSelect]),
    h('div', { class: 'c-wishlist__field' }, [h('label', { for: 'wl-min' }, 'Lowest price (₹)'), minInput]),
    h('div', { class: 'c-wishlist__field' }, [h('label', { for: 'wl-max' }, 'Highest price (₹)'), maxInput]),
    h('div', { class: 'c-wishlist__field c-wishlist__field--check' }, [stockInput, h('label', { for: 'wl-stock' }, 'In stock only')]),
  ]);
  const gridBox = h('div', {});
  const shell = h('div', { class: 'c-wishlist__shell' }, [h('div', { class: 'c-wishlist__top' }, [count, clearButton]), tools, gridBox]);

  function drawGrid() {
    const shown = applyView(cards, { sort, filters });
    const items = [
      ...shown.map((p) => createWishlistCard(p, { onMoveToCart: moveToCart, onRemove: (x) => removeOne(x.id, x.name) })),
      ...gone.map((id) => createUnavailableCard(id, { onRemove: (x) => removeOne(x) })),
    ];
    if (!items.length) {
      gridBox.replaceChildren(h('p', { class: 'c-wishlist__none' }, hasActiveFilters(filters) ? 'No saved products match these filters.' : ''));
      return;
    }
    gridBox.replaceChildren(h('ul', { class: 'c-wishlist__grid' }, items));
    if (hasActiveFilters(filters)) announce(`${shown.length} of ${cards.length} saved products shown`);
  }

  function draw() {
    const total = cards.length + gone.length;
    if (total === 0) {
      root.replaceChildren(
        emptyState({
          title: 'Your wishlist is empty',
          message: 'Tap the heart on any product to save it here.',
          action: { label: 'Continue shopping', href: buildPath('shop') },
        }),
      );
      return;
    }
    count.textContent = `${total} saved ${total === 1 ? 'item' : 'items'}`;
    if (shell.parentNode !== root) root.replaceChildren(shell);
    drawGrid();
  }

  // Keep the page in step with changes (removals here, other tabs, the navbar heart).
  wishlistService.subscribe(({ ids }) => {
    const known = new Set([...cards.map((c) => c.id), ...gone]);
    if (ids.every((id) => known.has(id))) {
      cards = cards.filter((c) => ids.includes(c.id));
      gone = gone.filter((id) => ids.includes(id));
      draw();
    } else {
      load(); // a product we have no card for yet
    }
  });

  await load();
}

start();

// END OF FILE
