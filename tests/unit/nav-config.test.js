// @path: tests/unit/nav-config.test.js
import { describe, expect, it } from 'vitest';
import { ADMIN_PAGES } from '../../src/admin/lib/breadcrumbs.js';
import {
  KNOWN_PERMISSIONS,
  NAV_GROUPS,
  PAGE_PERMISSIONS,
  hasAny,
  requiredPermissionsFor,
  visibleNav,
} from '../../src/admin/lib/nav-config.js';

const ANALYST = ['analytics.view', 'orders.view', 'catalog.view', 'inventory.view', 'customers.view'];
const SUPPORT = ['support.view', 'support.manage', 'orders.view', 'returns.view', 'returns.manage', 'customers.view', 'notifications.view'];

const labels = (granted) => visibleNav(granted).flatMap((g) => g.items.map((i) => i.key));

describe('nav-config', () => {
  it('every admin page has a permission entry', () => {
    for (const key of Object.keys(ADMIN_PAGES)) expect(Object.prototype.hasOwnProperty.call(PAGE_PERMISSIONS, key), key).toBe(true);
  });

  it('only uses permission keys that exist in the database', () => {
    for (const [page, required] of Object.entries(PAGE_PERMISSIONS)) {
      for (const key of required || []) expect(KNOWN_PERMISSIONS.includes(key), `${page}: ${key}`).toBe(true);
    }
  });

  it('unknown pages are closed by default', () => {
    expect(requiredPermissionsFor('does-not-exist')).toEqual(['staff.manage']);
  });

  it('hasAny: null means any staff, an array means at least one', () => {
    expect(hasAny([], null)).toBe(true);
    expect(hasAny([], ['orders.view'])).toBe(false);
    expect(hasAny(['orders.view'], ['returns.view', 'orders.view'])).toBe(true);
    expect(hasAny(new Set(['x.y']), ['x.y'])).toBe(true);
  });

  it('a staff member with no permissions sees only the dashboard and security', () => {
    expect(labels([])).toEqual(['index', 'security']);
  });

  it('an analyst sees reports and read pages but not staff, settings or coupons', () => {
    const keys = labels(ANALYST);
    expect(keys.includes('analytics')).toBe(true);
    expect(keys.includes('orders')).toBe(true);
    expect(keys.includes('staff')).toBe(false);
    expect(keys.includes('settings')).toBe(false);
    expect(keys.includes('coupons')).toBe(false);
  });

  it('a support agent sees requests and returns but not products or payments', () => {
    const keys = labels(SUPPORT);
    expect(keys.includes('requests')).toBe(true);
    expect(keys.includes('returns')).toBe(true);
    expect(keys.includes('products')).toBe(false);
    expect(keys.includes('payments')).toBe(false);
  });

  it('the owner (all permissions) sees every listed page', () => {
    const all = NAV_GROUPS.flatMap((g) => g.keys);
    expect(labels(KNOWN_PERMISSIONS)).toEqual(all);
  });

  it('empty groups are removed and links point at /admin', () => {
    const groups = visibleNav([]);
    expect(groups.map((g) => g.label)).toEqual(['Overview', 'Administration']);
    expect(groups[0].items[0].href).toBe('/admin/index.html');
    expect(groups[1].items[0].href).toBe('/admin/security.html');
  });
});

// END OF FILE
