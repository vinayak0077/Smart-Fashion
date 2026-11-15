/**
 * wishlistService (CONTRACTS section 4, D11).
 *
 * Holds product ids only. Guests: browser storage (key "wishlist"). Signed-in: database.
 * Adding the same product twice is not an error and never creates a duplicate (P2-8).
 * list() returns product cards: ids come from here, card data from the catalog repository
 * (getSummariesByIds, added in P2-8). Products that no longer exist are skipped quietly.
 */
import { AppError } from '../core/errors.js';
import { EVENTS, emit, on } from '../core/events.js';
import { local, onStorageChange } from '../core/storage.js';
import { getRepos } from '../repositories/registry.js';

export const MAX_ITEMS = 200;
const KEY = 'wishlist';

/** @type {string[]} product ids, newest first */
let ids = [];
let userId = null;
let queue = Promise.resolve();
let stopStorageWatch = null;

function cleanIds(list) {
  const seen = new Set();
  const out = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const id = typeof entry === 'string' ? entry : entry?.product_id;
    if (typeof id === 'string' && id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out.slice(0, MAX_ITEMS);
}

function announce() {
  emit(EVENTS.WISHLIST_CHANGED, { count: ids.length, ids: [...ids] });
}

function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

function checkProduct(productId) {
  if (typeof productId !== 'string' || !productId) throw new AppError('VALIDATION_FAILED', 'Choose a product.');
}

/** Saves a change; puts the old list back if the server refuses. */
async function change(next, save) {
  const previous = ids;
  ids = next;
  announce();
  try {
    await enqueue(async () => {
      if (userId) await save();
      else local.set(KEY, [...next]);
    });
  } catch (error) {
    ids = previous;
    announce();
    throw error;
  }
}

function watchOtherTabs() {
  if (stopStorageWatch) return;
  stopStorageWatch = onStorageChange(({ key }) => {
    if (userId || (key !== KEY && key !== `sf:${KEY}`)) return;
    ids = cleanIds(local.get(KEY, []));
    announce();
  });
}

export const wishlistService = {
  /**
   * Loads the list for this page; a guest list merges into the account once.
   * @param {import('../repositories/types.js').Session|null} session
   * @returns {Promise<{ merged: boolean }>}
   */
  async hydrate(session) {
    const nextUser = session?.userId ?? null;
    let merged = false;
    if (userId && !nextUser) {
      local.remove(KEY); // signed out: the local copy of that person's list goes away (D11)
      ids = [];
    }
    userId = nextUser;
    if (nextUser) {
      const guest = cleanIds(local.get(KEY, []));
      const mine = cleanIds(await getRepos().wishlist.list());
      for (const id of guest) {
        if (!mine.includes(id)) {
          await getRepos().wishlist.add({ productId: id }); // adding an existing product is not an error (P2-8)
          merged = true;
        }
      }
      if (guest.length > 0) local.remove(KEY); // only after every add was accepted
      ids = cleanIds([...guest.filter((id) => !mine.includes(id)), ...mine]);
    } else {
      ids = cleanIds(local.get(KEY, []));
    }
    watchOtherTabs();
    announce();
    return { merged };
  },

  /** Adds or removes. @returns {Promise<boolean>} true when the product is now in the wishlist */
  async toggle(productId, variantId) {
    checkProduct(productId);
    if (ids.includes(productId)) {
      await wishlistService.remove(productId);
      return false;
    }
    if (ids.length >= MAX_ITEMS) throw new AppError('VALIDATION_FAILED', 'Your wishlist is full.');
    await change([productId, ...ids], () => getRepos().wishlist.add({ productId, variantId }));
    return true;
  },

  async remove(productId) {
    checkProduct(productId);
    if (!ids.includes(productId)) return;
    await change(ids.filter((id) => id !== productId), () => getRepos().wishlist.remove(productId));
  },

  async clear() {
    await change([], () => getRepos().wishlist.clear());
  },

  /** Product cards for the saved ids, newest first. */
  async list(opts = {}) {
    if (ids.length === 0) return [];
    const cards = await getRepos().catalog.getSummariesByIds([...ids], opts);
    const byId = new Map((cards ?? []).map((c) => [c.id, c]));
    return ids.map((id) => byId.get(id)).filter(Boolean);
  },

  /** Sync. */
  has(productId) {
    return ids.includes(productId);
  },

  /** Sync. Saved product ids, newest first (a copy). */
  getIds() {
    return [...ids];
  },

  /** Sync. */
  count() {
    return ids.length;
  },

  /** @returns {() => void} unsubscribe */
  subscribe(handler) {
    return on(EVENTS.WISHLIST_CHANGED, handler);
  },
};

/** Tests only. */
export function resetWishlistServiceForTests() {
  if (stopStorageWatch) stopStorageWatch();
  stopStorageWatch = null;
  ids = [];
  userId = null;
  queue = Promise.resolve();
}

// END OF FILE
