/**
 * storage.js  -  safe localStorage/sessionStorage wrapper (PART 3.10).
 * Keys are namespaced "sf:". Every call is wrapped in try/catch because browsers can block
 * storage (private mode, full disk, strict settings). When storage is blocked, values live in
 * memory for the current page so the site keeps working.
 */
export const STORAGE_PREFIX = 'sf:';

function createMemoryBackend() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => void data.set(key, String(value)),
    removeItem: (key) => void data.delete(key),
    key: (index) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  };
}

/** Return window.localStorage / sessionStorage if it really works, else a memory backend. */
export function pickBackend(kind) {
  try {
    const candidate = globalThis[kind];
    if (!candidate) return createMemoryBackend();
    const probe = '__sf_probe__';
    candidate.setItem(probe, '1');
    candidate.removeItem(probe);
    return candidate;
  } catch {
    return createMemoryBackend();
  }
}

/**
 * @param {{ backend?: Storage, prefix?: string }} [options]
 */
export function createStore({
  backend = pickBackend('localStorage'),
  prefix = STORAGE_PREFIX,
} = {}) {
  const full = (key) => `${prefix}${key}`;

  function get(key, fallback = null) {
    try {
      const raw = backend.getItem(full(key));
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback; // missing, blocked, or not valid JSON
    }
  }

  /** @returns {boolean} true when the value was stored */
  function set(key, value) {
    try {
      backend.setItem(full(key), JSON.stringify(value));
      return true;
    } catch {
      return false; // quota exceeded or blocked
    }
  }

  function remove(key) {
    try {
      backend.removeItem(full(key));
    } catch {
      /* ignore */
    }
  }

  function keys() {
    const found = [];
    try {
      for (let i = 0; i < backend.length; i += 1) {
        const key = backend.key(i);
        if (key && key.startsWith(prefix)) found.push(key.slice(prefix.length));
      }
    } catch {
      /* ignore */
    }
    return found;
  }

  /** Removes only OUR keys (those starting with the prefix). */
  function clear() {
    keys().forEach(remove);
  }

  return { get, set, remove, keys, clear };
}

export const local = createStore({ backend: pickBackend('localStorage') });
export const session = createStore({ backend: pickBackend('sessionStorage') });

/**
 * Be told when ANOTHER tab changes one of our keys (cart, wishlist, auth). The browser fires
 * the "storage" event only in the other tabs, never in the tab that made the change.
 * @param {(change: { key: string, newValue: unknown, oldValue: unknown }) => void} callback
 * @returns {() => void} call to stop listening
 */
export function onStorageChange(callback, { prefix = STORAGE_PREFIX, target = globalThis } = {}) {
  const parse = (raw) => {
    if (raw === null || raw === undefined) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };
  const listener = (event) => {
    if (!event.key || !event.key.startsWith(prefix)) return;
    callback({
      key: event.key.slice(prefix.length),
      newValue: parse(event.newValue),
      oldValue: parse(event.oldValue),
    });
  };
  target.addEventListener('storage', listener);
  return () => target.removeEventListener('storage', listener);
}
