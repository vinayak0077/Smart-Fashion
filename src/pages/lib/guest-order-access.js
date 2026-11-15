/**
 * guest-order-access.js (PLAN_P5 003): remembers the access token a guest got when the order was created, so the
 * confirmation page can open that one order (PART 5.10.7). The token is kept in sessionStorage (this tab only),
 * is never logged, and is removed from the address bar as soon as it has been read, so it does not leak through
 * the browser history, a screenshot of the address, or the Referer header.
 *
 * The server stores only a hash of the token and checks it again on every request; nothing here is proof of anything.
 */
import { session as sessionStore } from '../../core/storage.js';

const KEY_PREFIX = 'order-token:';
const TOKEN_PARAM = 'token';
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{16,200}$/;

function keyFor(orderNumber) {
  return `${KEY_PREFIX}${String(orderNumber ?? '').trim().toUpperCase()}`;
}

/** True when `value` looks like a token (the server decides whether it is the right one). */
export function isTokenShape(value) {
  return typeof value === 'string' && TOKEN_SHAPE.test(value);
}

/** Keeps a guest's token for one order. Returns false if it was not stored. */
export function rememberOrderToken(orderNumber, token, store = sessionStore) {
  if (!String(orderNumber ?? '').trim() || !isTokenShape(token)) return false;
  return store.set(keyFor(orderNumber), token) !== false;
}

/** @returns {string|undefined} the remembered token for this order, if any */
export function getOrderToken(orderNumber, store = sessionStore) {
  const value = store.get(keyFor(orderNumber), null);
  return isTokenShape(value) ? value : undefined;
}

export function forgetOrderToken(orderNumber, store = sessionStore) {
  store.remove(keyFor(orderNumber));
}

/**
 * The address of the confirmation page. The token is added ONLY when one is given (guests); the page moves it into
 * session storage and strips it from the address bar.
 * @param {string} path the confirmation path, e.g. buildPath('order-confirmation', { orderNumber })
 * @param {string} [token]
 */
export function confirmationUrl(path, token) {
  if (!isTokenShape(token)) return path;
  return `${path}?${TOKEN_PARAM}=${encodeURIComponent(token)}`;
}

/**
 * Reads "?token=" from the address, remembers it for `orderNumber`, and removes it from the address bar.
 * Falls back to a token remembered earlier. Never throws.
 * @param {string} orderNumber
 * @param {{ location?: Location, history?: History, store?: object }} [env] for tests
 * @returns {string|undefined} the token to send to the server, if there is one
 */
export function takeOrderToken(orderNumber, env = {}) {
  const location = env.location ?? (typeof window !== 'undefined' ? window.location : null);
  const history = env.history ?? (typeof window !== 'undefined' ? window.history : null);
  const store = env.store ?? sessionStore;
  if (location) {
    try {
      const url = new URL(location.href);
      const fromUrl = url.searchParams.get(TOKEN_PARAM);
      if (fromUrl !== null) {
        url.searchParams.delete(TOKEN_PARAM);
        if (history?.replaceState) history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
        if (isTokenShape(fromUrl)) {
          rememberOrderToken(orderNumber, fromUrl, store);
          return fromUrl;
        }
      }
    } catch {
      /* a malformed address: fall through to the remembered token */
    }
  }
  return getOrderToken(orderNumber, store);
}

// END OF FILE
