// @path: src/admin/lib/breadcrumbs.js
/**
 * breadcrumbs.js (PLAN_P7 005): breadcrumb trail for admin pages (PART 7 sections 1 and 18).
 * Pure. Works for both /admin/products.html and /admin/products. Unknown pages get "Admin" + "Page".
 * Detail pages (product-edit, order-details...) hang under their list page.
 */
export const ADMIN_HOME = '/admin/index.html';

/** page key -> { label, parent key | null, group }. The page key is the file name without .html. */
export const ADMIN_PAGES = {
  index: { label: 'Dashboard', parent: null },
  products: { label: 'Products', parent: 'index' },
  'product-create': { label: 'Add product', parent: 'products' },
  'product-edit': { label: 'Edit product', parent: 'products' },
  inventory: { label: 'Inventory', parent: 'index' },
  categories: { label: 'Categories and collections', parent: 'index' },
  collections: { label: 'Collections', parent: 'categories' },
  orders: { label: 'Orders', parent: 'index' },
  'order-details': { label: 'Order details', parent: 'orders' },
  returns: { label: 'Returns and refunds', parent: 'index' },
  customers: { label: 'Customers', parent: 'index' },
  'customer-details': { label: 'Customer details', parent: 'customers' },
  requests: { label: 'Support requests', parent: 'index' },
  'request-details': { label: 'Request details', parent: 'requests' },
  coupons: { label: 'Coupons', parent: 'index' },
  reviews: { label: 'Reviews', parent: 'index' },
  content: { label: 'Homepage content', parent: 'index' },
  articles: { label: 'Articles', parent: 'index' },
  pages: { label: 'Content pages', parent: 'index' },
  navigation: { label: 'Navigation menus', parent: 'index' },
  shipping: { label: 'Shipping', parent: 'index' },
  payments: { label: 'Payments', parent: 'index' },
  analytics: { label: 'Reports', parent: 'index' },
  notifications: { label: 'Notifications', parent: 'index' },
  'activity-log': { label: 'Activity log', parent: 'index' },
  staff: { label: 'Staff', parent: 'index' },
  settings: { label: 'Settings', parent: 'index' },
  security: { label: 'Security', parent: 'index' },
  login: { label: 'Sign in', parent: null },
  'access-denied': { label: 'Access denied', parent: 'index' },
};

/** "/admin/product-edit.html" -> "product-edit"; "/admin/" or "/admin" -> "index". */
export function pageKeyFromPath(pathname) {
  const clean = String(pathname || '').split(/[?#]/)[0].replace(/\/+$/, '');
  const last = clean.split('/').pop() || '';
  const key = last.replace(/\.html$/, '');
  return !key || key === 'admin' ? 'index' : key;
}

function hrefFor(key) {
  return key === 'index' ? ADMIN_HOME : `/admin/${key}.html`;
}

/**
 * @param {string} pathname
 * @param {{ label?: string }} [options] label replaces the last crumb (for example a product name)
 * @returns {{ label: string, href: string | null }[]} the last crumb has href null (it is the current page)
 */
export function buildBreadcrumbs(pathname, options = {}) {
  let key = pageKeyFromPath(pathname);
  if (!ADMIN_PAGES[key]) {
    const crumbs = [{ label: 'Dashboard', href: ADMIN_HOME }, { label: options.label || 'Page', href: null }];
    return crumbs;
  }
  const trail = [];
  const seen = new Set();
  while (key && ADMIN_PAGES[key] && !seen.has(key)) {
    seen.add(key);
    trail.unshift({ label: ADMIN_PAGES[key].label, href: hrefFor(key) });
    key = ADMIN_PAGES[key].parent;
  }
  const last = trail.length - 1;
  trail[last] = { label: options.label || trail[last].label, href: null };
  return trail;
}

// END OF FILE
