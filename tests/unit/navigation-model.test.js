// @path: tests/unit/navigation-model.test.js
import { describe, expect, it } from 'vitest';
import { buildMenuTree, isAllowedLink, isExternal, validateNavItem } from '../../src/admin/lib/navigation-model.js';

const P = '22222222-2222-4222-8222-222222222222';

describe('isAllowedLink', () => {
  it('allows site paths and https', () => {
    for (const ok of ['/', '/shop', '/category/shirts', 'https://example.com/a']) expect(isAllowedLink(ok)).toBe(true);
  });
  it('blocks everything else', () => {
    for (const bad of ['', 'javascript:alert(1)', 'data:text/html,x', 'http://example.com', '//evil.example', 'shop', '/a b']) {
      expect(isAllowedLink(bad)).toBe(false);
    }
  });
});

describe('isExternal', () => {
  it('only https is external', () => {
    expect(isExternal('https://a.b')).toBe(true);
    expect(isExternal('/shop')).toBe(false);
  });
});

describe('validateNavItem', () => {
  it('accepts a good item', () => {
    const r = validateNavItem({ label: ' Shop ', link_url: '/shop' });
    expect(r.ok).toBe(true);
    expect(r.value).toMatchObject({ label: 'Shop', link_url: '/shop', open_in_new: false, parent_id: null, is_active: true });
  });
  it('requires label and link', () => {
    const r = validateNavItem({});
    expect(r.errors.label).toBeTruthy();
    expect(r.errors.link_url).toBeTruthy();
  });
  it('rejects javascript links', () => expect(validateNavItem({ label: 'x', link_url: 'javascript:alert(1)' }).ok).toBe(false));
  it('new tab only for https', () => {
    expect(validateNavItem({ label: 'x', link_url: '/shop', open_in_new: true }).value.open_in_new).toBe(false);
    expect(validateNavItem({ label: 'x', link_url: 'https://a.b', open_in_new: true }).value.open_in_new).toBe(true);
  });
  it('applies the two-level rule', () => {
    const rows = [{ id: P, parent_id: null }];
    expect(validateNavItem({ label: 'x', link_url: '/a', parent_id: P }, { rows }).ok).toBe(true);
    expect(validateNavItem({ label: 'x', link_url: '/a', parent_id: P }, { rows: [{ id: P, parent_id: 'q' }] }).errors.parent_id).toBeTruthy();
  });
});

describe('buildMenuTree', () => {
  it('sorts by order then label', () => {
    const t = buildMenuTree([
      { id: '1', label: 'B', parent_id: null, sort_order: 0 },
      { id: '2', label: 'A', parent_id: null, sort_order: 0 },
      { id: '3', label: 'C', parent_id: '1', sort_order: 0 },
    ]);
    expect(t.map((r) => r.id)).toEqual(['2', '1']);
    expect(t[1].children.map((r) => r.id)).toEqual(['3']);
  });
});

// END OF FILE
