// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  trapFocus,
  getFocusable,
  rememberFocus,
  announce,
  focusMain,
} from '../../src/core/a11y.js';
import { createStore, onStorageChange, STORAGE_PREFIX } from '../../src/core/storage.js';

function press(el, key, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
  el.dispatchEvent(event);
  return event;
}

describe('a11y', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });
  it('lists focusable elements and skips hidden/disabled ones', () => {
    const box = document.createElement('div');
    box.append(
      ...['a', 'b'].map((t) => Object.assign(document.createElement('button'), { textContent: t }))
    );
    const off = Object.assign(document.createElement('button'), { disabled: true });
    const hidden = Object.assign(document.createElement('button'), { hidden: true });
    box.append(off, hidden);
    document.body.append(box);
    expect(getFocusable(box)).toHaveLength(2);
  });
  it('trapFocus wraps Tab and Shift+Tab, and can be released', () => {
    const box = document.createElement('div');
    const [first, middle, last] = ['1', '2', '3'].map((t) =>
      Object.assign(document.createElement('button'), { textContent: t })
    );
    box.append(first, middle, last);
    document.body.append(box);
    const release = trapFocus(box);
    expect(document.activeElement).toBe(first);
    last.focus();
    expect(press(last, 'Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    expect(press(first, 'Tab', true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
    release();
    last.focus();
    expect(press(last, 'Tab').defaultPrevented).toBe(false);
  });
  it('rememberFocus puts focus back on the opener', () => {
    const opener = Object.assign(document.createElement('button'), { textContent: 'open' });
    const other = Object.assign(document.createElement('button'), { textContent: 'other' });
    document.body.append(opener, other);
    opener.focus();
    const restore = rememberFocus();
    other.focus();
    restore();
    expect(document.activeElement).toBe(opener);
  });
  it('announce() writes to a polite live region (and creates it if the page has none)', () => {
    vi.useFakeTimers();
    announce('Added to cart');
    vi.advanceTimersByTime(60);
    const region = document.getElementById('sf-live-polite');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toBe('Added to cart');
    announce('Error!', { politeness: 'assertive' });
    vi.advanceTimersByTime(60);
    expect(document.getElementById('sf-live-assertive').textContent).toBe('Error!');
    vi.useRealTimers();
  });
  it('focusMain() focuses <main id="main">', () => {
    const main = Object.assign(document.createElement('main'), { id: 'main' });
    main.setAttribute('tabindex', '-1');
    document.body.append(main);
    focusMain();
    expect(document.activeElement).toBe(main);
  });
});

describe('storage', () => {
  it('namespaces keys with "sf:" and stores JSON', () => {
    const store = createStore({ backend: window.localStorage });
    expect(store.set('cart', [{ variant_id: 'v1', quantity: 2 }])).toBe(true);
    expect(window.localStorage.getItem('sf:cart')).toBe('[{"variant_id":"v1","quantity":2}]');
    expect(store.get('cart')).toEqual([{ variant_id: 'v1', quantity: 2 }]);
    expect(store.get('missing', 'fallback')).toBe('fallback');
    expect(store.keys()).toContain('cart');
    store.remove('cart');
    expect(store.get('cart')).toBeNull();
  });
  it('clear() removes only OUR keys', () => {
    window.localStorage.setItem('other-app', 'keep');
    const store = createStore({ backend: window.localStorage });
    store.set('a', 1);
    store.clear();
    expect(store.keys()).toEqual([]);
    expect(window.localStorage.getItem('other-app')).toBe('keep');
  });
  it('survives corrupt JSON and a blocked/full storage', () => {
    window.localStorage.setItem('sf:bad', '{not json');
    expect(createStore({ backend: window.localStorage }).get('bad', 'safe')).toBe('safe');
    const blocked = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('quota');
      },
      removeItem() {
        throw new Error('blocked');
      },
      key() {
        throw new Error('blocked');
      },
      get length() {
        throw new Error('blocked');
      },
    };
    const store = createStore({ backend: blocked });
    expect(store.set('x', 1)).toBe(false);
    expect(store.get('x', 'fallback')).toBe('fallback');
    expect(() => store.remove('x')).not.toThrow();
    expect(store.keys()).toEqual([]);
  });
  it('onStorageChange reports only "sf:" keys from other tabs', () => {
    const seen = [];
    const stop = onStorageChange((change) => seen.push(change), { target: window });
    window.dispatchEvent(
      new StorageEvent('storage', { key: `${STORAGE_PREFIX}cart`, newValue: '[1]', oldValue: null })
    );
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated', newValue: '1' }));
    expect(seen).toEqual([{ key: 'cart', newValue: [1], oldValue: null }]);
    stop();
    window.dispatchEvent(
      new StorageEvent('storage', { key: `${STORAGE_PREFIX}cart`, newValue: '[2]' })
    );
    expect(seen).toHaveLength(1);
  });
});
