import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/core/storage.js';
import {
  confirmationUrl,
  forgetOrderToken,
  getOrderToken,
  isTokenShape,
  rememberOrderToken,
  takeOrderToken,
} from '../../src/pages/lib/guest-order-access.js';

const TOKEN = 'abcDEF1234567890_-abcDEF1234567890';

function memoryStore() {
  const data = new Map();
  const backend = {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
  };
  return createStore({ backend, prefix: 'sf:' });
}

function fakeEnv(href, store) {
  const calls = [];
  return {
    calls,
    store,
    location: { href },
    history: { state: null, replaceState: (...args) => calls.push(args) },
  };
}

describe('token shape', () => {
  it('accepts url-safe tokens of a sensible length', () => {
    expect(isTokenShape(TOKEN)).toBe(true);
  });
  it('refuses short, odd or non-text values', () => {
    for (const bad of [undefined, null, 12, '', 'short', 'has space aaaaaaaaaaaaaaaa', 'a'.repeat(201), 'bad/char/aaaaaaaaaaaaaaaa']) {
      expect(isTokenShape(bad)).toBe(false);
    }
  });
});

describe('remember / get / forget', () => {
  it('keeps one token per order number, ignoring case and spaces', () => {
    const store = memoryStore();
    expect(rememberOrderToken(' sf-100001 ', TOKEN, store)).toBe(true);
    expect(getOrderToken('SF-100001', store)).toBe(TOKEN);
    expect(getOrderToken('SF-100002', store)).toBeUndefined();
    forgetOrderToken('SF-100001', store);
    expect(getOrderToken('SF-100001', store)).toBeUndefined();
  });
  it('does not store a bad token or an empty order number', () => {
    const store = memoryStore();
    expect(rememberOrderToken('SF-100001', 'nope', store)).toBe(false);
    expect(rememberOrderToken('', TOKEN, store)).toBe(false);
    expect(getOrderToken('SF-100001', store)).toBeUndefined();
  });
});

describe('confirmationUrl', () => {
  it('adds the token only when there is a valid one', () => {
    expect(confirmationUrl('/order-confirmation/SF-100001')).toBe('/order-confirmation/SF-100001');
    expect(confirmationUrl('/order-confirmation/SF-100001', 'bad')).toBe('/order-confirmation/SF-100001');
    expect(confirmationUrl('/order-confirmation/SF-100001', TOKEN)).toBe(`/order-confirmation/SF-100001?token=${TOKEN}`);
  });
});

describe('takeOrderToken', () => {
  it('reads the token from the address, remembers it and removes it from the address bar', () => {
    const env = fakeEnv(`https://shop.test/order-confirmation/SF-100001?token=${TOKEN}&x=1#top`, memoryStore());
    expect(takeOrderToken('SF-100001', env)).toBe(TOKEN);
    expect(env.calls).toHaveLength(1);
    expect(env.calls[0][2]).toBe('/order-confirmation/SF-100001?x=1#top');
    expect(getOrderToken('SF-100001', env.store)).toBe(TOKEN);
  });
  it('uses the remembered token when the address has none', () => {
    const store = memoryStore();
    rememberOrderToken('SF-100001', TOKEN, store);
    const env = fakeEnv('https://shop.test/order-confirmation/SF-100001', store);
    expect(takeOrderToken('SF-100001', env)).toBe(TOKEN);
    expect(env.calls).toHaveLength(0);
  });
  it('removes a bad token from the address bar and returns nothing', () => {
    const env = fakeEnv('https://shop.test/order-confirmation/SF-100001?token=bad', memoryStore());
    expect(takeOrderToken('SF-100001', env)).toBeUndefined();
    expect(env.calls).toHaveLength(1);
    expect(env.calls[0][2]).toBe('/order-confirmation/SF-100001');
  });
  it('returns nothing for a signed-in visitor with no token', () => {
    const env = fakeEnv('https://shop.test/order-confirmation/SF-100001', memoryStore());
    expect(takeOrderToken('SF-100001', env)).toBeUndefined();
  });
});

// END OF FILE
