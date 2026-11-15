// @path: src/admin/lib/nav-config.js
/**
 * nav-config.js (PLAN_P7 009): which admin pages exist in the sidebar and which permission each one needs.
 * DISPLAY ONLY: hiding a link is a courtesy. The database (has_permission, RLS) decides what data a person can read.
 * The guard (src/admin/guard.js) and the sidebar both read PAGE_PERMISSIONS, so they can never disagree.
 * Permission keys are the 25 keys created in migration 20261031000200_platform.sql.
 * A value of null means "any signed-in staff member with a verified second factor".
 * An array means "at least one of these".
 */
import { ADMIN_HOME, ADMIN_PAGES } from './breadcrumbs.js';

export const KNOWN_PERMISSIONS = [
  'catalog.view', 'catalog.manage', 'inventory.view', 'inventory.manage', 'orders.view', 'orders.manage',
  'payments.view', 'payments.reconcile', 'refunds.manage', 'returns.view', 'returns.manage', 'support.view',
  'support.manage', 'reviews.moderate', 'coupons.manage', 'shipping.manage', 'tax.manage', 'settings.manage',
  'content.manage', 'analytics.view', 'customers.view', 'customers.manage', 'staff.manage', 'audit.view',
  'notifications.view',
];

/** page key -> permissions (any of), or null. Pages that need no staff role at all are listed in PUBLIC_PAGES. */
export const PAGE_PERMISSIONS = {
  index: null,
  products: ['catalog.view', 'catalog.manage'],
  'product-create': ['catalog.manage'],
  'product-edit': ['catalog.manage'],
  inventory: ['inventory.view', 'inventory.manage'],
  categories: ['catalog.view', 'catalog.manage'],
  collections: ['catalog.view', 'catalog.manage'],
  orders: ['orders.view'],
  'order-details': ['orders.view'],
  returns: ['returns.view'],
  customers: ['customers.view'],
  'customer-details': ['customers.view'],
  requests: ['support.view'],
  'request-details': ['support.view'],
  coupons: ['coupons.manage'],
  reviews: ['reviews.moderate'],
  content: ['content.manage'],
  articles: ['content.manage'],
  pages: ['content.manage'],
  navigation: ['content.manage'],
  shipping: ['shipping.manage'],
  payments: ['payments.view'],
  analytics: ['analytics.view'],
  notifications: ['notifications.view'],
  'activity-log': ['audit.view'],
  staff: ['staff.manage'],
  settings: ['settings.manage'],
  security: null,
  'access-denied': null,
  login: null,
};

/** Pages a visitor may open without being staff (the guard does not check a role for these). */
export const PUBLIC_PAGES = ['login'];

/** Sidebar groups, in order. Detail and create pages are not listed: they are reached from their list page. */
export const NAV_GROUPS = [
  { label: 'Overview', keys: ['index'] },
  { label: 'Catalog', keys: ['products', 'inventory', 'categories', 'collections'] },
  { label: 'Sales', keys: ['orders', 'returns', 'payments', 'coupons', 'shipping'] },
  { label: 'People', keys: ['customers', 'requests', 'reviews'] },
  { label: 'Content', keys: ['content', 'articles', 'pages', 'navigation'] },
  { label: 'Insights', keys: ['analytics', 'notifications', 'activity-log'] },
  { label: 'Administration', keys: ['staff', 'settings', 'security'] },
];

/** The permissions a page needs: null (any staff) or an array. Unknown pages need staff.manage (closed by default). */
export function requiredPermissionsFor(pageKey) {
  return Object.prototype.hasOwnProperty.call(PAGE_PERMISSIONS, pageKey) ? PAGE_PERMISSIONS[pageKey] : ['staff.manage'];
}

/** @param {string[]|Set<string>} granted @param {string[]|null} required */
export function hasAny(granted, required) {
  if (required === null || required === undefined) return true;
  const set = granted instanceof Set ? granted : new Set(granted || []);
  return required.some((key) => set.has(key));
}

function hrefFor(key) {
  return key === 'index' ? ADMIN_HOME : `/admin/${key}.html`;
}

/** Sidebar groups this person may see. Empty groups are dropped. */
export function visibleNav(granted) {
  return NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.keys
      .filter((key) => hasAny(granted, requiredPermissionsFor(key)))
      .map((key) => ({ key, label: ADMIN_PAGES[key]?.label ?? key.charAt(0).toUpperCase() + key.slice(1), href: hrefFor(key) })),
  })).filter((group) => group.items.length > 0);
}

// END OF FILE
