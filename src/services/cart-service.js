/**
 * cartService (CONTRACTS section 4, PART 3.10, D11).
 *
 * A cart line is ONLY { variant_id, quantity }. Prices are never stored.
 *  - Guests: lines live in browser storage (key "cart" in src/core/storage.js).
 *  - Signed-in: lines live in the database (CartRepository). The browser copy is removed.
 *  - hydrate(session) is called once per page load by bootstrap. A guest cart merges into the account here, once.
 *  - quote() ALWAYS asks the server (quote_cart). The browser never adds up prices.
 * Changes are saved one after another (never two writes at once) and rolled back if saving fails.
 */
import { AppError } from '../core/errors.js';
import { EVENTS, emit, on } from '../core/events.js';
import { local, onStorageChange, session as sessionStore } from '../core/storage.js';
import { getRepos } from '../repositories/registry.js';

export const MAX_LINE_QUANTITY = 100;
export const MAX_LINES = 100;
const CART_KEY = 'cart';
const PRICE_KEY = 'cart-seen-prices';

/** @type {Array<{variant_id: string, quantity: number}>} */
let lines = [];
let userId = null; // null = guest
let hydrated = false;
let queue = Promise.resolve();
let stopStorageWatch = null;

const copy = (list) => list.map((l) => ({ variant_id: l.variant_id, quantity: l.quantity }));

/** Fixes a list: merges duplicates, caps quantities, drops quantity 0. Never throws for bad stored data. */
export function cleanLines(list) {
  const byVariant = new Map();
  for (const l of Array.isArray(list) ? list : []) {
    const id = l?.variant_id;
    const qty = Number(l?.quantity);
    if (typeof id !== 'string' || !id || !Number.isInteger(qty) || qty < 1) continue;
    byVariant.set(id, Math.min(MAX_LINE_QUANTITY, (byVariant.get(id) ?? 0) + qty));
  }
  return [...byVariant].slice(0, MAX_LINES).map(([variant_id, quantity]) => ({ variant_id, quantity }));
}

function announceChange() {
  emit(EVENTS.CART_CHANGED, { count: cartService.count(), lines: copy(lines) });
}

/** Runs saves one at a time. */
function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

/** Writes `next` to the right place. On failure the old lines come back and the error is thrown. */
async function commit(next) {
  const previous = lines;
  lines = next;
  announceChange();
  try {
    await enqueue(async () => {
      if (userId) await getRepos().cart.replace(copy(next));
      else local.set(CART_KEY, copy(next));
    });
  } catch (error) {
    lines = previous;
    announceChange();
    throw error;
  }
}

function checkQuantity(qty) {
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_LINE_QUANTITY) {
    throw new AppError('VALIDATION_FAILED', `Choose a quantity from 1 to ${MAX_LINE_QUANTITY}.`, { field: 'quantity' });
  }
}

function checkVariant(variantId) {
  if (typeof variantId !== 'string' || !variantId) throw new AppError('VALIDATION_FAILED', 'Choose a size and colour.');
}

/** Lowers quantities that are above the stock the server reports. Best effort: on any problem the lines are kept. */
async function capToStock(list) {
  if (list.length === 0) return { lines: list, capped: false };
  try {
    const stock = await getRepos().catalog.getAvailability(list.map((l) => l.variant_id));
    let capped = false;
    const out = [];
    for (const l of list) {
      const available = stock?.[l.variant_id]?.available;
      if (typeof available === 'number' && available >= 0 && available < l.quantity) {
        capped = true;
        if (available > 0) out.push({ variant_id: l.variant_id, quantity: available });
      } else {
        out.push(l);
      }
    }
    return { lines: out, capped };
  } catch {
    return { lines: list, capped: false };
  }
}

/** Another tab changed the guest cart: follow it. */
function watchOtherTabs() {
  if (stopStorageWatch) return;
  stopStorageWatch = onStorageChange(({ key }) => {
    if (userId || (key !== CART_KEY && key !== `sf:${CART_KEY}`)) return;
    lines = cleanLines(local.get(CART_KEY, []));
    announceChange();
  });
}

function emptyQuote(opts = {}) {
  return {
    lines: [],
    coupon: null,
    shipping: { method: opts.shippingMethod || 'standard', charge_minor: 0, estimated_min_days: 0, estimated_max_days: 0, serviceable: false, reason: 'cart_empty' },
    cod_charge_minor: 0,
    tax: { total_minor: 0, breakup: [] },
    subtotal_minor: 0,
    discount_total_minor: 0,
    total_minor: 0,
    currency: 'INR',
    price_changes: [],
  };
}

/** Compares the prices in this quote with the ones seen before in this browser tab. */
function findPriceChanges(quote) {
  const seen = sessionStore.get(PRICE_KEY, {}) || {};
  const changes = [];
  const next = {};
  for (const l of quote.lines ?? []) {
    if (!l.variant_id || !Number.isSafeInteger(l.unit_price_minor) || (l.issues ?? []).includes('unavailable')) continue;
    next[l.variant_id] = l.unit_price_minor;
    const before = seen[l.variant_id];
    if (Number.isSafeInteger(before) && before !== l.unit_price_minor) {
      changes.push({ variant_id: l.variant_id, from_minor: before, to_minor: l.unit_price_minor });
    }
  }
  sessionStore.set(PRICE_KEY, next);
  return changes;
}

export const cartService = {
  /**
   * Loads the cart for this page. Merges a guest cart into the account once.
   * @param {import('../repositories/types.js').Session|null} session
   * @returns {Promise<{ merged: boolean, capped: boolean }>} merged/capped tell the page to show a one-time toast
   */
  async hydrate(session) {
    const nextUser = session?.userId ?? null;
    let merged = false;
    let capped = false;
    if (userId && !nextUser) {
      // Signed out: the local copy of that person's cart goes away (D11).
      local.remove(CART_KEY);
      sessionStore.remove(PRICE_KEY);
      lines = [];
    }
    userId = nextUser;
    if (nextUser) {
      const guest = cleanLines(local.get(CART_KEY, []));
      if (guest.length > 0) {
        const result = await getRepos().cart.merge(guest);
        local.remove(CART_KEY); // only after the server accepted the merge
        merged = true;
        const fitted = await capToStock(cleanLines(result));
        capped = fitted.capped;
        lines = fitted.lines;
        if (capped) await getRepos().cart.replace(copy(lines));
      } else {
        lines = cleanLines(await getRepos().cart.load());
      }
    } else {
      lines = cleanLines(local.get(CART_KEY, []));
    }
    hydrated = true;
    watchOtherTabs();
    announceChange();
    return { merged, capped };
  },

  async add(variantId, qty = 1) {
    checkVariant(variantId);
    checkQuantity(qty);
    const found = lines.find((l) => l.variant_id === variantId);
    if (!found && lines.length >= MAX_LINES) {
      throw new AppError('VALIDATION_FAILED', 'The cart has too many different items.');
    }
    const next = found
      ? lines.map((l) => (l.variant_id === variantId ? { ...l, quantity: Math.min(MAX_LINE_QUANTITY, l.quantity + qty) } : l))
      : [...lines, { variant_id: variantId, quantity: qty }];
    await commit(next);
  },

  async setQty(variantId, qty) {
    checkVariant(variantId);
    if (qty === 0) return cartService.remove(variantId);
    checkQuantity(qty);
    if (!lines.some((l) => l.variant_id === variantId)) throw new AppError('NOT_FOUND', 'That item is not in your cart.');
    await commit(lines.map((l) => (l.variant_id === variantId ? { ...l, quantity: qty } : l)));
  },

  async remove(variantId) {
    checkVariant(variantId);
    await commit(lines.filter((l) => l.variant_id !== variantId));
  },

  async clear() {
    await commit([]);
  },

  /** Current lines (a copy). */
  getLines() {
    return copy(lines);
  },

  /**
   * Asks the server for the totals. `price_changes` lists variants whose price differs from the last quote this tab saw.
   * @returns {Promise<import('../repositories/types.js').Quote & { price_changes: Array<{variant_id: string, from_minor: number, to_minor: number}> }>}
   */
  async quote(opts = {}) {
    if (lines.length === 0) return emptyQuote(opts);
    const quote = await getRepos().pricing.quoteCart({
      items: copy(lines),
      couponCode: opts.couponCode || undefined,
      pincode: opts.pincode || undefined,
      shippingMethod: opts.shippingMethod || undefined,
      paymentMethod: opts.paymentMethod || undefined,
      signal: opts.signal,
    });
    return { ...quote, price_changes: findPriceChanges(quote) };
  },

  /** Total number of items (sync). */
  count() {
    return lines.reduce((n, l) => n + l.quantity, 0);
  },

  /** @returns {() => void} unsubscribe */
  subscribe(handler) {
    return on(EVENTS.CART_CHANGED, handler);
  },

  isHydrated() {
    return hydrated;
  },
};

/** Tests only: forget everything in memory. */
export function resetCartServiceForTests() {
  if (stopStorageWatch) stopStorageWatch();
  stopStorageWatch = null;
  lines = [];
  userId = null;
  hydrated = false;
  queue = Promise.resolve();
}

// END OF FILE
