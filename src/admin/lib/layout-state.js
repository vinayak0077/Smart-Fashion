// @path: src/admin/lib/layout-state.js
/**
 * layout-state.js (PLAN_P7 019, added): pure helpers for the admin layout. No DOM.
 */
import { ADMIN_PAGES } from './breadcrumbs.js';

/**
 * Which sidebar link is "current". Detail pages (order-details) are not in the sidebar, so the nearest ancestor
 * that is in the sidebar is used (orders). Returns null when nothing matches.
 * @param {string} pageKey
 * @param {string[]} navKeys keys that are shown in the sidebar for this person
 */
export function activeNavKey(pageKey, navKeys) {
  const keys = new Set(navKeys);
  const seen = new Set();
  let key = pageKey;
  while (key && !seen.has(key)) {
    if (keys.has(key)) return key;
    seen.add(key);
    key = ADMIN_PAGES[key]?.parent ?? null;
  }
  return null;
}

/** "order_manager" -> "Order manager". Empty or missing -> "Staff". */
export function roleLabel(roleKey) {
  const text = String(roleKey ?? '').replace(/[_-]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Staff';
}

// END OF FILE
