/**
 * routes.config.js  -  THE single list of clean URLs (decision D03, PART 3.2).
 *
 * This file is plain data plus two tiny pure helpers. It has NO Node or browser
 * APIs, so it is imported by all three of:
 *   1. vite.config.js        -> dev-server rewrites (clean URLs in `npm run dev`)
 *   2. scripts/hosting.mjs   -> the generated Netlify `_redirects` file
 *   3. src/core/router.js    -> reading :params from the current path in the browser
 * Because they all read THIS file, they can never disagree.
 *
 * To add a page: add ONE entry here, create its .html template at the project root,
 * and re-run `npm test` (a test checks every template file exists).
 *
 * Fields
 *   name      unique id, used by buildPath() and the router
 *   pattern   the clean URL. ":something" is a variable part (a "param")
 *   template  the real HTML file that serves this URL
 *   access    public | authenticated | recovery-link | oauth-callback | owner-or-token
 *   phase     the build phase (PART 4) that implements the page
 *   params    (optional) fixed params for alias routes, e.g. /sale -> slug "sale"
 *   rewrite   (optional) false = no redirect rule needed (the file is served directly)
 *   status    (optional) HTTP status for the rewrite; default 200
 *
 * @typedef {Object} Route
 * @property {string} name
 * @property {string} pattern
 * @property {string} template
 * @property {'public'|'authenticated'|'recovery-link'|'oauth-callback'|'owner-or-token'} access
 * @property {number} phase
 * @property {Record<string,string>} [params]
 * @property {boolean} [rewrite]
 * @property {number} [status]
 */

/** @type {Route[]} */
export const ROUTES = [
  // ---------------------------------------------------------------- STOREFRONT
  {
    name: 'home',
    pattern: '/',
    template: '/index.html',
    access: 'public',
    phase: 3,
    rewrite: false,
  },
  { name: 'shop', pattern: '/shop', template: '/shop.html', access: 'public', phase: 3 },
  {
    name: 'category',
    pattern: '/category/:slug',
    template: '/category.html',
    access: 'public',
    phase: 3,
  },
  {
    name: 'collection',
    pattern: '/collections/:slug',
    template: '/collection.html',
    access: 'public',
    phase: 3,
  },
  // Aliases: these four short URLs open the collection page with a fixed slug.
  {
    name: 'new-arrivals',
    pattern: '/new-arrivals',
    template: '/collection.html',
    access: 'public',
    phase: 3,
    params: { slug: 'new-arrivals' },
  },
  {
    name: 'sale',
    pattern: '/sale',
    template: '/collection.html',
    access: 'public',
    phase: 3,
    params: { slug: 'sale' },
  },
  {
    name: 'trending',
    pattern: '/trending',
    template: '/collection.html',
    access: 'public',
    phase: 3,
    params: { slug: 'trending' },
  },
  {
    name: 'featured',
    pattern: '/featured',
    template: '/collection.html',
    access: 'public',
    phase: 3,
    params: { slug: 'featured' },
  },
  {
    name: 'product',
    pattern: '/products/:slug',
    template: '/product.html',
    access: 'public',
    phase: 3,
  },
  { name: 'search', pattern: '/search', template: '/search.html', access: 'public', phase: 3 },
  {
    name: 'articles',
    pattern: '/articles',
    template: '/articles.html',
    access: 'public',
    phase: 3,
  },
  {
    name: 'article',
    pattern: '/articles/:slug',
    template: '/article.html',
    access: 'public',
    phase: 3,
  },
  { name: 'page', pattern: '/pages/:slug', template: '/page.html', access: 'public', phase: 6 },
  { name: 'contact', pattern: '/contact', template: '/contact.html', access: 'public', phase: 6 },
  // Auth: three URLs, one template. The router tells the page which one was opened.
  { name: 'login', pattern: '/login', template: '/auth.html', access: 'public', phase: 4 },
  { name: 'signup', pattern: '/signup', template: '/auth.html', access: 'public', phase: 4 },
  {
    name: 'forgot-password',
    pattern: '/forgot-password',
    template: '/auth.html',
    access: 'public',
    phase: 4,
  },
  {
    name: 'reset-password',
    pattern: '/reset-password',
    template: '/reset-password.html',
    access: 'recovery-link',
    phase: 4,
  },
  {
    name: 'auth-callback',
    pattern: '/auth/callback',
    template: '/auth-callback.html',
    access: 'oauth-callback',
    phase: 4,
  },
  { name: 'cart', pattern: '/cart', template: '/cart.html', access: 'public', phase: 4 },
  {
    name: 'wishlist',
    pattern: '/wishlist',
    template: '/wishlist.html',
    access: 'public',
    phase: 4,
  },
  {
    name: 'checkout',
    pattern: '/checkout',
    template: '/checkout.html',
    access: 'public',
    phase: 5,
  },
  {
    name: 'order-confirmation',
    pattern: '/order-confirmation/:orderNumber',
    template: '/order-confirmation.html',
    access: 'owner-or-token',
    phase: 5,
  },
  {
    name: 'track-order',
    pattern: '/track-order',
    template: '/track-order.html',
    access: 'public',
    phase: 5,
  },
  // Account: one template, several sections.
  {
    name: 'account',
    pattern: '/account',
    template: '/account.html',
    access: 'authenticated',
    phase: 6,
  },
  {
    name: 'account-profile',
    pattern: '/account/profile',
    template: '/account.html',
    access: 'authenticated',
    phase: 6,
  },
  {
    name: 'account-orders',
    pattern: '/account/orders',
    template: '/account.html',
    access: 'authenticated',
    phase: 6,
  },
  {
    name: 'account-order',
    pattern: '/account/orders/:id',
    template: '/account.html',
    access: 'authenticated',
    phase: 6,
  },
  {
    name: 'account-addresses',
    pattern: '/account/addresses',
    template: '/account.html',
    access: 'authenticated',
    phase: 6,
  },
  {
    name: 'account-settings',
    pattern: '/account/settings',
    template: '/account.html',
    access: 'authenticated',
    phase: 6,
  },
  {
    name: 'account-returns',
    pattern: '/account/returns',
    template: '/account.html',
    access: 'authenticated',
    phase: 6,
  },
  {
    name: 'account-support',
    pattern: '/account/support',
    template: '/account.html',
    access: 'authenticated',
    phase: 6,
  },
  {
    name: 'not-found',
    pattern: '/404',
    template: '/404.html',
    access: 'public',
    phase: 3,
    status: 404,
  },
];

/**
 * Admin pages are real files (/admin/login.html, /admin/orders.html, ...), so they need
 * no clean-URL rewrite. "/admin" alone opens /admin/index.html.
 */
export const ADMIN_DIRECTORY = '/admin';

/** Turn any path into a canonical form: one leading slash, no trailing slash, no "//". */
export function normalizePath(pathname) {
  const path =
    '/' +
    String(pathname || '/')
      .split('/')
      .filter(Boolean)
      .join('/');
  return path;
}

/**
 * Find the route that serves `pathname`.
 * @param {string} pathname  e.g. "/products/blue-jeans"
 * @param {Route[]} [routes]
 * @returns {{ route: Route, params: Record<string,string> } | null}
 */
export function matchRoute(pathname, routes = ROUTES) {
  const segments = normalizePath(pathname).split('/').filter(Boolean);
  for (const route of routes) {
    const patternSegments = route.pattern.split('/').filter(Boolean);
    if (patternSegments.length !== segments.length) continue;
    const params = { ...(route.params || {}) };
    let matched = true;
    for (let i = 0; i < patternSegments.length; i += 1) {
      const want = patternSegments[i];
      const got = segments[i];
      if (want.startsWith(':')) {
        let decoded;
        try {
          decoded = decodeURIComponent(got);
        } catch {
          matched = false; // malformed %-escape: treat as "no such page"
          break;
        }
        params[want.slice(1)] = decoded;
      } else if (want !== got) {
        matched = false;
        break;
      }
    }
    if (matched) return { route, params };
  }
  return null;
}

/**
 * Build a real URL path from a route name and params.
 * @param {string} name   e.g. "product"
 * @param {Record<string,string|number>} [params]  e.g. { slug: "blue-jeans" }
 * @param {Route[]} [routes]
 * @returns {string} e.g. "/products/blue-jeans"
 */
export function buildPath(name, params = {}, routes = ROUTES) {
  const route = routes.find((r) => r.name === name);
  if (!route) throw new Error(`Unknown route name: ${name}`);
  return (
    '/' +
    route.pattern
      .split('/')
      .filter(Boolean)
      .map((segment) => {
        if (!segment.startsWith(':')) return segment;
        const key = segment.slice(1);
        const value = params[key];
        if (value === undefined || value === null || value === '') {
          throw new Error(`Route "${name}" needs the param "${key}"`);
        }
        return encodeURIComponent(String(value));
      })
      .join('/')
  );
}
