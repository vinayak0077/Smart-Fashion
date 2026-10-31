// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  getPathParam,
  getQuery,
  setQuery,
  buildUrl,
  safeNextPath,
  buildLoginUrl,
  getCurrentRoute,
} from '../../src/core/router.js';

describe('router (browser side)', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/products/blue-jeans?color=navy&size=M&size=L');
  });
  it('reads path params, route and query', () => {
    expect(getPathParam('slug')).toBe('blue-jeans');
    expect(getPathParam('nothing')).toBeNull();
    expect(getCurrentRoute()?.route.name).toBe('product');
    const q = getQuery();
    expect(q.get('color')).toBe('navy');
    expect(q.getAll('size')).toEqual(['M', 'L']);
  });
  it('setQuery edits the URL without reloading, supports arrays and removal', () => {
    const next = setQuery({ color: null, page: 2, size: ['S', 'XL'] });
    const params = new URLSearchParams(window.location.search);
    expect(next).toBe(window.location.pathname + window.location.search);
    expect(params.has('color')).toBe(false);
    expect(params.get('page')).toBe('2');
    expect(params.getAll('size')).toEqual(['S', 'XL']);
    expect(window.location.pathname).toBe('/products/blue-jeans');
  });
  it('setQuery({replace:true}) does not add a history entry', () => {
    const before = window.history.length;
    setQuery({ color: 'black' }, { replace: true });
    expect(window.history.length).toBe(before);
    setQuery({ color: 'white' });
    expect(window.history.length).toBe(before + 1);
  });
  it('builds URLs from route names', () => {
    expect(
      buildUrl('product', { slug: 'blue jeans' }, { color: 'navy', empty: '', nope: null })
    ).toBe('/products/blue%20jeans?color=navy');
    expect(buildUrl('category', { slug: 'shirts' }, { size: ['M', 'L'] })).toBe(
      '/category/shirts?size=M&size=L'
    );
  });
  it('builds a login URL that returns here', () => {
    expect(buildLoginUrl({ pathname: '/cart', search: '?a=1' })).toBe(
      '/login?next=%2Fcart%3Fa%3D1'
    );
  });
  it('safeNextPath accepts only same-site paths (blocks open redirects)', () => {
    expect(safeNextPath('/cart?x=1#top')).toBe('/cart?x=1#top');
    expect(safeNextPath('/account/orders')).toBe('/account/orders');
    for (const evil of [
      '//evil.example',
      'https://evil.example',
      'javascript:alert(1)',
      '/\\evil.example',
      '/\n//evil.example',
      '',
      null,
      undefined,
      42,
      'cart',
    ]) {
      expect(safeNextPath(evil)).toBe('/');
    }
    expect(safeNextPath('//evil.example', '/home-fallback')).toBe('/home-fallback');
  });
  it('safeNextPath refuses to send people back to a login page (no loops)', () => {
    expect(safeNextPath('/login')).toBe('/');
    expect(safeNextPath('/signup?x=1')).toBe('/');
  });
});
