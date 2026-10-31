/**
 * router.js  -  reading and building clean URLs (decision D03, PART 3.10).
 * The list of URLs lives in /routes.config.js (the single source of truth).
 * Filters, sort and page number live in the query string so URLs can be shared.
 */
import { ROUTES, matchRoute, buildPath } from '../../routes.config.js';

export { ROUTES, matchRoute, buildPath };

/** The route for the page currently open, or null. */
export function getCurrentRoute(location = window.location) {
  return matchRoute(location.pathname);
}

/**
 * Value of a :param in the current path, e.g. getPathParam('slug') on /products/blue-jeans.
 * Returns null when the page has no such param.
 */
export function getPathParam(name, location = window.location) {
  return matchRoute(location.pathname)?.params[name] ?? null;
}

/** Current query string as URLSearchParams (use .get(), .getAll(), .has()). */
export function getQuery(location = window.location) {
  return new URLSearchParams(location.search);
}

/**
 * Change query parameters WITHOUT reloading the page.
 *   setQuery({ color: 'navy', page: null })   -> sets color, removes page
 *   setQuery({ size: ['M', 'L'] })            -> ?size=M&size=L
 * A value of null, undefined or '' removes the parameter.
 * @param {Record<string, string|number|null|undefined|Array<string|number>>} updates
 * @param {{ replace?: boolean }} [options] replace=true edits history instead of adding to it
 * @returns {string} the new path + query
 */
export function setQuery(updates, { replace = false } = {}, win = window) {
  const url = new URL(win.location.href);
  for (const [key, value] of Object.entries(updates)) {
    url.searchParams.delete(key);
    if (Array.isArray(value)) {
      value.forEach((v) => url.searchParams.append(key, String(v)));
    } else if (value !== null && value !== undefined && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  const next = url.pathname + url.search + url.hash;
  const current = win.location.pathname + win.location.search + win.location.hash;
  if (next !== current) {
    win.history[replace ? 'replaceState' : 'pushState'](win.history.state, '', next);
  }
  return next;
}

/**
 * Build a URL from a route name.
 *   buildUrl('product', { slug: 'blue-jeans' }, { color: 'navy' }) -> "/products/blue-jeans?color=navy"
 */
export function buildUrl(routeName, params = {}, query = {}) {
  const path = buildPath(routeName, params);
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) value.forEach((v) => search.append(key, String(v)));
    else if (value !== null && value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

const AUTH_ROUTE_NAMES = new Set([
  'login',
  'signup',
  'forgot-password',
  'reset-password',
  'auth-callback',
]);

/**
 * Make a "?next=" value safe to redirect to. Only same-site paths are accepted, which blocks
 * "open redirect" tricks such as ?next=//evil.example or ?next=https://evil.example.
 * Anything unsafe (or pointing back at a login page) returns the fallback.
 * @param {unknown} next
 * @param {string} [fallback]
 */
export function safeNextPath(next, fallback = '/') {
  if (
    typeof next !== 'string' ||
    !next.startsWith('/') ||
    next.startsWith('//') ||
    next.includes('\\')
  ) {
    return fallback;
  }
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (/[\u0000-\u001F\u007F]/.test(next)) return fallback;
  try {
    const probe = new URL(next, 'https://sf.invalid');
    if (probe.origin !== 'https://sf.invalid') return fallback;
    const hit = matchRoute(probe.pathname);
    if (hit && AUTH_ROUTE_NAMES.has(hit.route.name)) return fallback;
    return probe.pathname + probe.search + probe.hash;
  } catch {
    return fallback;
  }
}

/** URL of the login page that returns here afterwards: "/login?next=%2Fcart". */
export function buildLoginUrl(location = window.location) {
  return buildUrl('login', {}, { next: location.pathname + location.search });
}
