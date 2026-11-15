// @path: tests/unit/layout-state.test.js
import { describe, expect, it } from 'vitest';
import { activeNavKey, roleLabel } from '../../src/admin/lib/layout-state.js';

describe('activeNavKey', () => {
  const nav = ['index', 'products', 'orders', 'staff'];
  it('uses the page itself when it is in the sidebar', () => {
    expect(activeNavKey('orders', nav)).toBe('orders');
  });
  it('uses the nearest parent for detail pages', () => {
    expect(activeNavKey('order-details', nav)).toBe('orders');
    expect(activeNavKey('product-edit', nav)).toBe('products');
  });
  it('falls back to the dashboard for pages under it that are hidden', () => {
    expect(activeNavKey('access-denied', nav)).toBe('index');
  });
  it('returns null for unknown pages or when nothing matches', () => {
    expect(activeNavKey('nonsense', nav)).toBeNull();
    expect(activeNavKey('orders', [])).toBeNull();
  });
});

describe('roleLabel', () => {
  it('makes a readable label', () => {
    expect(roleLabel('order_manager')).toBe('Order manager');
    expect(roleLabel('owner')).toBe('Owner');
  });
  it('handles missing values', () => {
    expect(roleLabel(null)).toBe('Staff');
    expect(roleLabel('')).toBe('Staff');
  });
});

// END OF FILE
