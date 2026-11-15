/**
 * account-nav.js (PLAN_P6 001): pure helpers for the account sidebar.
 *  - ACCOUNT_SECTIONS: the final sidebar list (PART 5.6 additions). Logout is a button, not a link, so it is not in the list.
 *  - sectionForPath(pathname): which section is active for an address.
 *  - loginRedirectUrl(pathname, search): where to send a visitor who is not signed in (private content is not rendered first).
 * ASSUMED, not yet checked against routes.config.js: /account/profile exists as a route (DECISIONS_LOG P6-01).
 */

export const ACCOUNT_SECTIONS = Object.freeze([
  Object.freeze({ key: 'overview', label: 'Overview', href: '/account' }),
  Object.freeze({ key: 'profile', label: 'Profile', href: '/account/profile' }),
  Object.freeze({ key: 'orders', label: 'Orders', href: '/account/orders' }),
  Object.freeze({ key: 'addresses', label: 'Addresses', href: '/account/addresses' }),
  Object.freeze({ key: 'wishlist', label: 'Wishlist', href: '/wishlist' }),
  Object.freeze({ key: 'returns', label: 'Returns', href: '/account/returns' }),
  Object.freeze({ key: 'support', label: 'Support requests', href: '/account/support' }),
  Object.freeze({ key: 'settings', label: 'Settings', href: '/account/settings' }),
]);

/**
 * @param {string} pathname e.g. "/account/orders/abc"
 * @returns {string|null} a section key, or null when the address is not an account address
 */
export function sectionForPath(pathname) {
  if (typeof pathname !== 'string') return null;
  const path = pathname.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  if (path === '/wishlist') return 'wishlist';
  if (path === '/account') return 'overview';
  if (!path.startsWith('/account/')) return null;
  const first = path.split('/')[2];
  const match = ACCOUNT_SECTIONS.find((s) => s.key === first);
  return match ? match.key : 'overview';
}

/**
 * Login address with a safe ?next= (only addresses on this site, never another site).
 * @param {string} pathname
 * @param {string} [search] e.g. "?tab=1"
 */
export function loginRedirectUrl(pathname, search = '') {
  const path = typeof pathname === 'string' && pathname.startsWith('/') && !pathname.startsWith('//') ? pathname : '/account';
  const query = typeof search === 'string' && search.startsWith('?') ? search : '';
  return `/login?next=${encodeURIComponent(path + query)}`;
}

// END OF FILE
