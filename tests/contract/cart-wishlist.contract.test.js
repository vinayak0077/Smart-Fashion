/**
 * Cart and wishlist contracts (PLAN_P2 file 037). Same pattern as catalog.contract.test.js.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { initMemoryBackend, sampleCatalog, uid } from '../../src/adapters/memory/index.js';
import { getRepos, resetRepos } from '../../src/repositories/registry.js';

const ADAPTERS = [
  { name: 'in-memory', start: () => initMemoryBackend(sampleCatalog()) },
];

describe.each(ADAPTERS)('CartRepository contract: $name', ({ start }) => {
  let cart;
  beforeEach(async () => {
    resetRepos();
    const backend = start();
    await backend.signInAs();
    cart = getRepos().cart;
  });

  it('load returns an empty list for a new customer', async () => {
    expect(await cart.load()).toEqual([]);
  });

  it('replace saves exactly the lines given and load returns them', async () => {
    const saved = await cart.replace([{ variant_id: uid(11), quantity: 2 }, { variant_id: uid(21), quantity: 1 }]);
    expect(saved).toHaveLength(2);
    expect(await cart.load()).toEqual(saved);
    await cart.replace([{ variant_id: uid(21), quantity: 3 }]);
    expect(await cart.load()).toEqual([{ variant_id: uid(21), quantity: 3 }]);
  });

  it('replace merges duplicate variants, caps at 100 and drops quantity 0', async () => {
    const saved = await cart.replace([
      { variant_id: uid(11), quantity: 60 },
      { variant_id: uid(11), quantity: 70 },
      { variant_id: uid(21), quantity: 0 },
    ]);
    expect(saved).toEqual([{ variant_id: uid(11), quantity: 100 }]);
  });

  it('replace rejects lines that are not valid', async () => {
    await expect(cart.replace('nope')).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(cart.replace([{ variant_id: uid(11), quantity: 1.5 }])).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(cart.replace([{ quantity: 1 }])).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('merge adds guest lines to the account cart without duplicates', async () => {
    await cart.replace([{ variant_id: uid(11), quantity: 2 }]);
    const merged = await cart.merge([{ variant_id: uid(11), quantity: 3 }, { variant_id: uid(31), quantity: 1 }]);
    expect(merged.find((l) => l.variant_id === uid(11)).quantity).toBe(5);
    expect(merged).toHaveLength(2);
    expect(await cart.load()).toEqual(merged);
  });

  it('a cart line holds only variant_id and quantity (no prices)', async () => {
    const [line] = await cart.replace([{ variant_id: uid(11), quantity: 1, price_minor: 1 }]);
    expect(Object.keys(line).sort()).toEqual(['quantity', 'variant_id']);
  });

  it('every method needs a signed-in customer', async () => {
    await getRepos().auth.signOut();
    await expect(cart.load()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await expect(cart.replace([])).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await expect(cart.merge([])).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
  });
});

describe.each(ADAPTERS)('WishlistRepository contract: $name', ({ start }) => {
  let wishlist;
  beforeEach(async () => {
    resetRepos();
    const backend = start();
    await backend.signInAs();
    wishlist = getRepos().wishlist;
  });

  it('list is empty at first', async () => {
    expect(await wishlist.list()).toEqual([]);
  });

  it('add then list returns the saved item with its fields', async () => {
    await wishlist.add({ productId: uid(1) });
    const [item] = await wishlist.list();
    expect(item).toMatchObject({ product_id: uid(1), color_id: null, variant_id: null });
    expect(typeof item.id).toBe('string');
    expect(typeof item.added_at).toBe('string');
  });

  it('adding the same item twice is not an error and keeps one copy', async () => {
    await wishlist.add({ productId: uid(1) });
    await wishlist.add({ productId: uid(1) });
    expect(await wishlist.list()).toHaveLength(1);
  });

  it('remove takes out every colour/variant of that product only', async () => {
    await wishlist.add({ productId: uid(1), variantId: uid(11) });
    await wishlist.add({ productId: uid(1), variantId: uid(12) });
    await wishlist.add({ productId: uid(2) });
    await wishlist.remove(uid(1));
    const left = await wishlist.list();
    expect(left.map((i) => i.product_id)).toEqual([uid(2)]);
  });

  it('removing something that is not there is not an error', async () => {
    await expect(wishlist.remove(uid(3))).resolves.toBeUndefined();
  });

  it('clear empties the list', async () => {
    await wishlist.add({ productId: uid(1) });
    await wishlist.add({ productId: uid(2) });
    await wishlist.clear();
    expect(await wishlist.list()).toEqual([]);
  });

  it('add rejects an item with no product id', async () => {
    await expect(wishlist.add({})).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('every method needs a signed-in customer', async () => {
    await getRepos().auth.signOut();
    await expect(wishlist.list()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await expect(wishlist.add({ productId: uid(1) })).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
  });
});

// END OF FILE
