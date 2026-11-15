/**
 * cartService unit tests (PLAN_P2 file 038): guest cart, guest -> account merge, caps, duplicates, rollback, quote.
 * Uses the in-memory adapter behind the registry and a fake browser storage.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initMemoryBackend, sampleCatalog, uid } from '../../src/adapters/memory/index.js';
import { resetRepos } from '../../src/repositories/registry.js';
import { MAX_LINE_QUANTITY, cartService, cleanLines, resetCartServiceForTests } from '../../src/services/cart-service.js';
import { EVENTS, on } from '../../src/core/events.js';
import { local, session as sessionStore } from '../../src/core/storage.js';

// cartService listens for changes made in other browser tabs. Plain Node has no window events, so give it harmless ones.
if (typeof globalThis.addEventListener !== 'function') {
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
}

let backend;
const V_SHIRT_M = uid(11); // stock 5
const V_SHIRT_L = uid(12); // stock 2
const V_JEANS_32 = uid(21); // stock 4
const V_JEANS_34 = uid(22); // stock 0

beforeEach(async () => {
  resetCartServiceForTests();
  resetRepos();
  local.clear();
  sessionStore.clear();
  backend = initMemoryBackend(sampleCatalog());
});

const guestSession = null;
async function signedIn() {
  const s = await backend.signInAs();
  return s;
}

describe('cleanLines', () => {
  it('merges duplicates, caps at 100, drops bad lines', () => {
    expect(
      cleanLines([
        { variant_id: 'a', quantity: 60 },
        { variant_id: 'a', quantity: 70 },
        { variant_id: 'b', quantity: 0 },
        { variant_id: '', quantity: 1 },
        { variant_id: 'c', quantity: 1.5 },
        null,
      ]),
    ).toEqual([{ variant_id: 'a', quantity: MAX_LINE_QUANTITY }]);
  });
  it('never throws for stored rubbish', () => {
    expect(cleanLines('x')).toEqual([]);
    expect(cleanLines(undefined)).toEqual([]);
  });
});

describe('guest cart', () => {
  beforeEach(async () => {
    await cartService.hydrate(guestSession);
  });

  it('starts empty', () => {
    expect(cartService.count()).toBe(0);
    expect(cartService.getLines()).toEqual([]);
  });

  it('add stores only variant_id and quantity in browser storage', async () => {
    await cartService.add(V_SHIRT_M, 2);
    expect(local.get('cart')).toEqual([{ variant_id: V_SHIRT_M, quantity: 2 }]);
    expect(cartService.count()).toBe(2);
  });

  it('adding the same variant again adds to the quantity (no duplicate line)', async () => {
    await cartService.add(V_SHIRT_M, 2);
    await cartService.add(V_SHIRT_M, 3);
    expect(cartService.getLines()).toEqual([{ variant_id: V_SHIRT_M, quantity: 5 }]);
  });

  it('quantity is capped at 100 per line', async () => {
    await cartService.add(V_SHIRT_M, 90);
    await cartService.add(V_SHIRT_M, 90);
    expect(cartService.getLines()[0].quantity).toBe(MAX_LINE_QUANTITY);
  });

  it('rejects quantities that are not whole numbers from 1 to 100', async () => {
    for (const bad of [0, -1, 1.5, 101, NaN, '2']) {
      await expect(cartService.add(V_SHIRT_M, bad)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    await expect(cartService.add('', 1)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(cartService.count()).toBe(0);
  });

  it('setQty changes, setQty 0 removes, unknown item is NOT_FOUND', async () => {
    await cartService.add(V_SHIRT_M, 2);
    await cartService.setQty(V_SHIRT_M, 4);
    expect(cartService.count()).toBe(4);
    await expect(cartService.setQty(V_JEANS_32, 1)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await cartService.setQty(V_SHIRT_M, 0);
    expect(cartService.getLines()).toEqual([]);
  });

  it('remove and clear work', async () => {
    await cartService.add(V_SHIRT_M, 1);
    await cartService.add(V_JEANS_32, 1);
    await cartService.remove(V_SHIRT_M);
    expect(cartService.getLines().map((l) => l.variant_id)).toEqual([V_JEANS_32]);
    await cartService.clear();
    expect(cartService.count()).toBe(0);
    expect(local.get('cart')).toEqual([]);
  });

  it('announces cart:changed with the count', async () => {
    const seen = [];
    const stop = on(EVENTS.CART_CHANGED, (p) => seen.push(p.count));
    await cartService.add(V_SHIRT_M, 2);
    stop();
    expect(seen.at(-1)).toBe(2);
  });

  it('restores the guest cart on the next page load', async () => {
    await cartService.add(V_SHIRT_M, 2);
    resetCartServiceForTests();
    await cartService.hydrate(null);
    expect(cartService.count()).toBe(2);
  });

  it('ignores damaged stored data', async () => {
    local.set('cart', [{ variant_id: V_SHIRT_M, quantity: 'many' }, { variant_id: V_JEANS_32, quantity: 2 }]);
    resetCartServiceForTests();
    await cartService.hydrate(null);
    expect(cartService.getLines()).toEqual([{ variant_id: V_JEANS_32, quantity: 2 }]);
  });

  it('rolls back and throws when saving fails', async () => {
    const spy = vi.spyOn(local, 'set').mockImplementation(() => {
      throw new Error('disk full');
    });
    await expect(cartService.add(V_SHIRT_M, 1)).rejects.toThrow();
    expect(cartService.count()).toBe(0);
    spy.mockRestore();
  });
});

describe('guest -> account merge (once, in hydrate)', () => {
  it('adds guest lines to the account cart, sums duplicates and removes the local copy', async () => {
    const session = await signedIn();
    await backend.repos.cart.replace([{ variant_id: V_SHIRT_M, quantity: 1 }]);
    local.set('cart', [{ variant_id: V_SHIRT_M, quantity: 2 }, { variant_id: V_JEANS_32, quantity: 1 }]);
    const result = await cartService.hydrate(session);
    expect(result.merged).toBe(true);
    expect(cartService.getLines()).toEqual([
      { variant_id: V_SHIRT_M, quantity: 3 },
      { variant_id: V_JEANS_32, quantity: 1 },
    ]);
    expect(local.get('cart')).toBeNull();
    expect(await backend.repos.cart.load()).toEqual(cartService.getLines());
  });

  it('does not merge a second time on the next page load', async () => {
    const session = await signedIn();
    local.set('cart', [{ variant_id: V_SHIRT_M, quantity: 2 }]);
    await cartService.hydrate(session);
    resetCartServiceForTests();
    const second = await cartService.hydrate(session);
    expect(second.merged).toBe(false);
    expect(cartService.count()).toBe(2);
  });

  it('lowers quantities to the stock the server reports and says so', async () => {
    const session = await signedIn();
    local.set('cart', [{ variant_id: V_SHIRT_L, quantity: 9 }, { variant_id: V_JEANS_34, quantity: 1 }]);
    const result = await cartService.hydrate(session);
    expect(result.capped).toBe(true);
    expect(cartService.getLines()).toEqual([{ variant_id: V_SHIRT_L, quantity: 2 }]); // sold-out line dropped
    expect(await backend.repos.cart.load()).toEqual(cartService.getLines());
  });

  it('keeps the local copy when the server merge fails', async () => {
    const session = await signedIn();
    local.set('cart', [{ variant_id: V_SHIRT_M, quantity: 2 }]);
    backend.repos.cart.merge = async () => {
      throw new Error('server down');
    };
    await expect(cartService.hydrate(session)).rejects.toThrow();
    expect(local.get('cart')).toEqual([{ variant_id: V_SHIRT_M, quantity: 2 }]);
  });

  it('signed-in changes go to the account, not browser storage', async () => {
    const session = await signedIn();
    await cartService.hydrate(session);
    await cartService.add(V_SHIRT_M, 2);
    expect(await backend.repos.cart.load()).toEqual([{ variant_id: V_SHIRT_M, quantity: 2 }]);
    expect(local.get('cart')).toBeNull();
  });

  it('signing out clears the local copy and the in-memory lines', async () => {
    const session = await signedIn();
    await cartService.hydrate(session);
    await cartService.add(V_SHIRT_M, 2);
    await cartService.hydrate(null);
    expect(cartService.count()).toBe(0);
    expect(local.get('cart')).toBeNull();
  });

  it('a failed account save rolls the lines back', async () => {
    const session = await signedIn();
    await cartService.hydrate(session);
    backend.repos.cart.replace = async () => {
      throw new Error('server down');
    };
    await expect(cartService.add(V_SHIRT_M, 1)).rejects.toThrow();
    expect(cartService.count()).toBe(0);
  });
});

describe('quote', () => {
  it('an empty cart returns a zero quote without asking the server', async () => {
    await cartService.hydrate(null);
    const spy = vi.spyOn(backend.repos.pricing, 'quoteCart');
    const q = await cartService.quote();
    expect(spy).not.toHaveBeenCalled();
    expect(q.total_minor).toBe(0);
    expect(q.shipping.reason).toBe('cart_empty');
  });

  it('a cart with items sends ONLY variant_id and quantity to the server', async () => {
    await cartService.hydrate(null);
    await cartService.add(V_SHIRT_M, 2);
    const spy = vi.spyOn(backend.repos.pricing, 'quoteCart');
    const q = await cartService.quote({ pincode: '141401' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].items).toEqual([{ variant_id: V_SHIRT_M, quantity: 2 }]);
    expect(q.subtotal_minor).toBe(259800); // totals come from the adapter, not the browser
  });

  it('reports price_changes against the last quote this tab saw', async () => {
    await cartService.hydrate(null);
    await cartService.add(V_SHIRT_M, 1);
    const first = await cartService.quote();
    expect(first.price_changes).toEqual([]);
    backend.state.products.find((p) => p.id === uid(1)).variants[0].price_minor = 139900;
    const second = await cartService.quote();
    expect(second.price_changes).toEqual([{ variant_id: V_SHIRT_M, from_minor: 129900, to_minor: 139900 }]);
  });

  it('flags lines the server says are short of stock', async () => {
    await cartService.hydrate(null);
    await cartService.add(V_SHIRT_L, 5);
    const q = await cartService.quote();
    expect(q.lines[0].issues).toContain('insufficient_stock');
  });
});

// END OF FILE
