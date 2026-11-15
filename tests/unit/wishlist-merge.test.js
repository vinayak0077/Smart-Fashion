/**
 * Guest wishlist -> account merge (PLAN_P4 file 023): no duplicates, local copy removed only after success.
 * The in-memory adapter ignores a second add of the same (product, variant); the service also never lists a product twice.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { initMemoryBackend, sampleCatalog, uid } from '../../src/adapters/memory/index.js';
import { resetRepos } from '../../src/repositories/registry.js';
import { resetWishlistServiceForTests, wishlistService } from '../../src/services/wishlist-service.js';
import { local, session as sessionStore } from '../../src/core/storage.js';

if (typeof globalThis.addEventListener !== 'function') {
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
}

const P1 = uid(1);
const P2 = uid(2);
const P3 = uid(3);
let backend;

beforeEach(() => {
  resetWishlistServiceForTests();
  resetRepos();
  local.clear();
  sessionStore.clear();
  backend = initMemoryBackend(sampleCatalog());
});

const accountIds = async () => (await backend.repos.wishlist.list()).map((x) => x.product_id);

describe('wishlist merge', () => {
  it('adds guest products to the account and removes the local copy', async () => {
    const session = await backend.signInAs();
    local.set('wishlist', [P1, P2]);
    const result = await wishlistService.hydrate(session);
    expect(result.merged).toBe(true);
    expect((await accountIds()).sort()).toEqual([P1, P2].sort());
    expect(local.get('wishlist')).toBeNull();
  });

  it('a product in both lists is not duplicated', async () => {
    const session = await backend.signInAs();
    await backend.repos.wishlist.add({ productId: P1 });
    local.set('wishlist', [P1, P2]);
    await wishlistService.hydrate(session);
    expect(wishlistService.count()).toBe(2);
    expect((await accountIds()).filter((id) => id === P1)).toHaveLength(1);
  });

  it('repeated ids in the guest list count once', async () => {
    const session = await backend.signInAs();
    local.set('wishlist', [P3, P3, P3]);
    await wishlistService.hydrate(session);
    expect(wishlistService.count()).toBe(1);
    expect(await accountIds()).toEqual([P3]);
  });

  it('does not merge a second time on the next page load', async () => {
    const session = await backend.signInAs();
    local.set('wishlist', [P1]);
    await wishlistService.hydrate(session);
    resetWishlistServiceForTests();
    const second = await wishlistService.hydrate(session);
    expect(second.merged).toBe(false);
    expect(wishlistService.count()).toBe(1);
  });

  it('keeps the local copy when the server refuses an add', async () => {
    const session = await backend.signInAs();
    local.set('wishlist', [P1]);
    backend.repos.wishlist.add = async () => {
      throw new Error('server down');
    };
    await expect(wishlistService.hydrate(session)).rejects.toThrow();
    expect(local.get('wishlist')).toEqual([P1]);
  });

  it('signing out clears the local copy and the list', async () => {
    const session = await backend.signInAs();
    await wishlistService.hydrate(session);
    await wishlistService.toggle(P1);
    await wishlistService.hydrate(null);
    expect(wishlistService.count()).toBe(0);
    expect(local.get('wishlist')).toBeNull();
  });

  it('list() returns cards for saved products, newest first', async () => {
    await wishlistService.hydrate(null);
    await wishlistService.toggle(P1);
    await wishlistService.toggle(P2);
    const cards = await wishlistService.list();
    expect(cards.map((c) => c.id)).toEqual([P2, P1]);
  });
});

// END OF FILE
