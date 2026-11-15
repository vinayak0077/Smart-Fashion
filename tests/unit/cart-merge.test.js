/**
 * Guest cart + account cart merge (PLAN_P4 file 017): sums, caps at stock, no duplicate lines.
 * Uses the in-memory adapter behind the registry and fake browser storage.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { initMemoryBackend, sampleCatalog, uid } from '../../src/adapters/memory/index.js';
import { resetRepos } from '../../src/repositories/registry.js';
import { cartService, resetCartServiceForTests } from '../../src/services/cart-service.js';
import { local, session as sessionStore } from '../../src/core/storage.js';

if (typeof globalThis.addEventListener !== 'function') {
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
}

const V_SHIRT_M = uid(11); // stock 5
const V_SHIRT_L = uid(12); // stock 2
const V_JEANS_32 = uid(21); // stock 4
const V_JEANS_34 = uid(22); // stock 0
let backend;

beforeEach(() => {
  resetCartServiceForTests();
  resetRepos();
  local.clear();
  sessionStore.clear();
  backend = initMemoryBackend(sampleCatalog());
});

describe('cart merge', () => {
  it('caps the summed quantity at stock when guest + account go over', async () => {
    const session = await backend.signInAs();
    await backend.repos.cart.replace([{ variant_id: V_SHIRT_M, quantity: 4 }]);
    local.set('cart', [{ variant_id: V_SHIRT_M, quantity: 4 }]); // 8 in total, stock is 5
    const result = await cartService.hydrate(session);
    expect(result.capped).toBe(true);
    expect(cartService.getLines()).toEqual([{ variant_id: V_SHIRT_M, quantity: 5 }]);
  });

  it('never creates two lines for the same variant', async () => {
    const session = await backend.signInAs();
    await backend.repos.cart.replace([{ variant_id: V_JEANS_32, quantity: 1 }]);
    local.set('cart', [
      { variant_id: V_JEANS_32, quantity: 1 },
      { variant_id: V_JEANS_32, quantity: 1 },
    ]);
    await cartService.hydrate(session);
    const lines = cartService.getLines();
    expect(lines.filter((l) => l.variant_id === V_JEANS_32)).toHaveLength(1);
    expect(lines[0].quantity).toBe(3);
  });

  it('drops sold-out lines but keeps the rest', async () => {
    const session = await backend.signInAs();
    local.set('cart', [
      { variant_id: V_JEANS_34, quantity: 2 },
      { variant_id: V_SHIRT_L, quantity: 1 },
    ]);
    await cartService.hydrate(session);
    expect(cartService.getLines()).toEqual([{ variant_id: V_SHIRT_L, quantity: 1 }]);
  });

  it('an empty guest cart leaves the account cart as it was and reports no merge', async () => {
    const session = await backend.signInAs();
    await backend.repos.cart.replace([{ variant_id: V_SHIRT_M, quantity: 2 }]);
    const result = await cartService.hydrate(session);
    expect(result.merged).toBe(false);
    expect(cartService.getLines()).toEqual([{ variant_id: V_SHIRT_M, quantity: 2 }]);
  });

  it('the merged cart is what the account stores', async () => {
    const session = await backend.signInAs();
    local.set('cart', [{ variant_id: V_SHIRT_M, quantity: 1 }]);
    await cartService.hydrate(session);
    expect(await backend.repos.cart.load()).toEqual(cartService.getLines());
    expect(local.get('cart')).toBeNull();
  });
});

// END OF FILE
