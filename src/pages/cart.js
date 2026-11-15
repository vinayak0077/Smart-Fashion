/**
 * Cart page entry (PLAN_P4 015). The cart holds only variant ids and quantities (cartService). EVERY number on the
 * page comes from cartService.quote() (quote_cart): the page never adds up a price. A stale quote request is
 * cancelled when a newer one starts. Problems (price change, stock, unavailable) show on the line and block checkout.
 * The picture and product link need `productService.getVariantDisplay` (PLAN_P4 013b); without it rows show text only.
 */
import { initPage } from '../core/bootstrap.js';
import { announce } from '../core/a11y.js';
import { h } from '../core/dom.js';
import { isAbortError, userMessage } from '../core/errors.js';
import { formatMoney } from '../core/money.js';
import { buildPath } from '../core/router.js';
import { session as sessionStore } from '../core/storage.js';
import { createCartLine } from '../components/cart-line.js';
import { createOrderSummary } from '../components/order-summary.js';
import { emptyState, errorState, skeleton } from '../components/states.js';
import { toast } from '../components/toast.js';
import { cartService } from '../services/cart-service.js';
import { productService } from '../services/product-service.js';
import { couponStatus, lineNotice, priceChangesByVariant } from './lib/cart-view-state.js';
import '../styles/pages/cart.css';

const COUPON_KEY = 'cart-coupon'; // a code the person typed, never a price
const PIN_KEY = 'cart-pin';
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Token-coloured shopping bag (PART 5.5: no external image). */
function bagIllustration() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', '96');
  svg.setAttribute('height', '96');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'c-cart-empty__art');
  for (const [tag, attrs] of [
    ['path', { d: 'M12 22h40l-3 32H15z' }],
    ['path', { d: 'M24 28v-6a8 8 0 0 1 16 0v6' }],
  ]) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.setAttribute('fill', 'none');
    node.setAttribute('stroke', 'currentColor');
    node.setAttribute('stroke-width', '2');
    node.setAttribute('stroke-linejoin', 'round');
    node.setAttribute('stroke-linecap', 'round');
    svg.append(node);
  }
  return svg;
}

async function start() {
  const state = await initPage();
  if (!state) return; // the setup screen is showing
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');
  if (state.cart?.capped) toast.info('Some quantities in your cart were lowered to what is in stock.');

  const root = document.getElementById('cart-root');
  if (!root) return;

  let couponCode = sessionStore.get(COUPON_KEY, '') || '';
  let pincode = sessionStore.get(PIN_KEY, '') || '';
  let couponMessage = null;
  let controller = null;
  let sequence = 0;
  let scheduled = false;
  let busy = false;
  let drawn = false; // true once the two-column layout exists
  let summary = null;
  let linesList = null;
  const displayCache = new Map();

  function showEmpty() {
    drawn = false;
    summary = null;
    root.className = 'l-cart l-cart--empty';
    root.replaceChildren(
      h('div', { class: 'c-cart-empty' }, [
        bagIllustration(),
        emptyState({ title: 'Your cart is empty', message: 'Find something you love in the collection.', action: { label: 'Start shopping', href: buildPath('shop') } }),
      ]),
    );
  }

  async function loadDisplay(variantIds) {
    const missing = variantIds.filter((id) => !displayCache.has(id));
    if (missing.length === 0 || typeof productService.getVariantDisplay !== 'function') return;
    try {
      const found = (await productService.getVariantDisplay(missing)) ?? {};
      for (const id of missing) displayCache.set(id, found[id] ?? null);
    } catch {
      /* pictures are a nicety: the cart still works without them */
    }
  }

  function drawLayout() {
    root.className = 'l-cart';
    linesList = h('ul', { class: 'c-cart__lines' });
    summary = createOrderSummary({
      formatMoney,
      checkoutHref: buildPath('checkout'),
      shopHref: buildPath('shop'),
      onApplyCoupon: async (code) => {
        couponCode = code;
        couponMessage = null;
        sessionStore.set(COUPON_KEY, code);
        await refresh();
      },
      onRemoveCoupon: async () => {
        couponCode = '';
        couponMessage = null;
        sessionStore.remove(COUPON_KEY);
        await refresh();
      },
      onCheckPin: async (pin) => {
        pincode = pin;
        sessionStore.set(PIN_KEY, pin);
        await refresh();
      },
    });
    root.replaceChildren(h('section', { class: 'l-cart__items', 'aria-label': 'Items in your cart' }, [linesList]), h('div', { class: 'l-cart__summary' }, [summary.el]));
    drawn = true;
  }

  function drawQuote(quote) {
    if (!drawn) drawLayout();
    const changes = priceChangesByVariant(quote);
    const handles = [];

    async function act(task) {
      if (busy) return;
      busy = true;
      handles.forEach((hd) => hd.setBusy(true));
      try {
        await task();
      } catch (error) {
        toast.error(userMessage(error));
      } finally {
        busy = false; // the change event redraws the page with fresh numbers
        handles.forEach((hd) => hd.setBusy(false));
      }
    }

    linesList.replaceChildren(
      ...quote.lines.map((line) => {
        const handle = createCartLine({
          line,
          display: displayCache.get(line.variant_id) ?? undefined,
          notice: lineNotice(line),
          priceChange: changes.get(line.variant_id) ?? null,
          formatMoney,
          onQuantity: (variantId, qty) => act(() => cartService.setQty(variantId, qty)),
          onRemove: (variantId) => act(() => cartService.remove(variantId)),
        });
        handles.push(handle);
        return handle.el;
      }),
    );

    // A code the server rejected is forgotten, so it is not sent again on every change.
    const status = couponStatus(quote);
    if (status.state === 'rejected') {
      couponCode = '';
      sessionStore.remove(COUPON_KEY);
    }
    summary.update({ quote, couponCode, pincode, couponMessage });
    announce(`Cart updated. Total ${formatMoney(quote.total_minor)}.`);
  }

  async function refresh() {
    if (controller) controller.abort();
    controller = new AbortController();
    const mine = (sequence += 1);
    if (cartService.count() === 0) {
      showEmpty();
      return;
    }
    if (!drawn) root.replaceChildren(skeleton({ kind: 'block', label: 'Loading your cart' }));
    try {
      const quote = await cartService.quote({ couponCode: couponCode || undefined, pincode: pincode || undefined, signal: controller.signal });
      if (mine !== sequence) return;
      if (!quote.lines.length) {
        showEmpty();
        return;
      }
      await loadDisplay(quote.lines.map((l) => l.variant_id));
      if (mine !== sequence) return;
      drawQuote(quote);
    } catch (error) {
      if (isAbortError(error) || mine !== sequence) return;
      drawn = false;
      root.className = 'l-cart l-cart--empty';
      root.replaceChildren(errorState({ error, title: 'We could not load your cart', onRetry: refresh }));
    }
  }

  // Own changes and changes made in other tabs both arrive as "cart:changed".
  cartService.subscribe(() => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      refresh();
    });
  });

  await refresh();
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'cart') {
  start();
}

// END OF FILE
