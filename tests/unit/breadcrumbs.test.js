// @path: tests/unit/breadcrumbs.test.js
import { describe, expect, it } from 'vitest';
import { ADMIN_PAGES, buildBreadcrumbs, pageKeyFromPath } from '../../src/admin/lib/breadcrumbs.js';

describe('breadcrumbs', () => {
  it('finds the page key from a path', () => {
    expect(pageKeyFromPath('/admin/product-edit.html')).toBe('product-edit');
    expect(pageKeyFromPath('/admin/orders')).toBe('orders');
    expect(pageKeyFromPath('/admin/')).toBe('index');
    expect(pageKeyFromPath('/admin')).toBe('index');
    expect(pageKeyFromPath('/admin/orders.html?page=2#top')).toBe('orders');
  });

  it('the dashboard is a single current crumb', () => {
    expect(buildBreadcrumbs('/admin/index.html')).toEqual([{ label: 'Dashboard', href: null }]);
  });

  it('a detail page hangs under its list page', () => {
    expect(buildBreadcrumbs('/admin/order-details.html')).toEqual([
      { label: 'Dashboard', href: '/admin/index.html' },
      { label: 'Orders', href: '/admin/orders.html' },
      { label: 'Order details', href: null },
    ]);
  });

  it('can replace the last label (for example with an order number)', () => {
    const crumbs = buildBreadcrumbs('/admin/order-details.html', { label: 'SF-1001' });
    expect(crumbs.at(-1)).toEqual({ label: 'SF-1001', href: null });
  });

  it('unknown pages still get a safe trail', () => {
    expect(buildBreadcrumbs('/admin/whatever.html')).toEqual([
      { label: 'Dashboard', href: '/admin/index.html' },
      { label: 'Page', href: null },
    ]);
  });

  it('every parent exists and there are no loops', () => {
    for (const [key, page] of Object.entries(ADMIN_PAGES)) {
      if (page.parent) expect(ADMIN_PAGES[page.parent], key).toBeDefined();
      expect(buildBreadcrumbs(`/admin/${key}.html`).length, key).toBeLessThan(5);
    }
  });
});

// END OF FILE
