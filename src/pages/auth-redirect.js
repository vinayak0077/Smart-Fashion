// src/pages/lib/auth-redirect.js
// Pure helpers for the ?next= value on the login pages (PART 5.3).
// Only a same-site relative path is ever accepted. Anything else falls back.

export const DEFAULT_NEXT = '/account';

// Pages that must never be a "next" target (would loop or confuse the flow).
const AUTH_PATHS = ['/login', '/signup', '/forgot-password', '/reset-password', '/auth/callback'];

// A dummy origin used only to check where a value would really point.
const PROBE_ORIGIN = 'https://site.invalid';

/**
 * Returns a safe same-site path (with query and hash), or `fallback`.
 * @param {unknown} raw      value from ?next=
 * @param {string} [fallback] used when raw is missing or unsafe
 * @returns {string}
 */
export function safeNext(raw, fallback = DEFAULT_NEXT) {
  if (typeof raw !== 'string') return fallback;
  const value = raw.trim();
  if (value === '' || value.length > 2048) return fallback;

  // Must start with one slash. "//host" and "/\host" are treated as other sites by browsers.
  if (value[0] !== '/' || value[1] === '/' || value[1] === '\\') return fallback;

  // No backslashes and no control characters (tabs and newlines are silently removed by
  // browsers, which could turn "/<tab>/evil.com" into "//evil.com").
  // eslint-disable-next-line no-control-regex
  if (value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value)) return fallback;

  // Final proof: resolve it and make sure it stays on the same origin.
  let url;
  try {
    url = new URL(value, PROBE_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== PROBE_ORIGIN) return fallback;

  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (AUTH_PATHS.includes(path)) return fallback;

  return url.pathname + url.search + url.hash;
}

/**
 * Builds "/login?next=..." (or another auth path). A missing or unsafe next adds nothing.
 * @param {string} [next]
 * @param {string} [authPath]
 * @returns {string}
 */
export function authUrlWithNext(next, authPath = '/login') {
  const safe = safeNext(next, '');
  if (!safe) return authPath;
  return `${authPath}?next=${encodeURIComponent(safe)}`;
}

/**
 * Reads ?next= from a query string (e.g. window.location.search) and makes it safe.
 * @param {string} search
 * @param {string} [fallback]
 * @returns {string}
 */
export function nextFromSearch(search, fallback = DEFAULT_NEXT) {
  const params = new URLSearchParams(typeof search === 'string' ? search : '');
  return safeNext(params.get('next'), fallback);
}

// END OF FILE
