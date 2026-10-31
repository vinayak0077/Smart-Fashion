import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROUTES, matchRoute, buildPath, normalizePath } from '../../routes.config.js';
import { buildRedirects } from '../../scripts/hosting.mjs';
import { findHtmlInputs } from '../../scripts/html-inputs.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

describe('routes.config.js', () => {
  it('has unique names and unique patterns', () => {
    const names = ROUTES.map((r) => r.name);
    const patterns = ROUTES.map((r) => r.pattern);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(patterns).size).toBe(patterns.length);
  });
  it('every route points at a template file that exists', () => {
    for (const route of ROUTES) {
      expect(existsSync(join(root, route.template)), `${route.name} -> ${route.template}`).toBe(
        true
      );
    }
  });
  it('matches static, dynamic, alias and nested routes', () => {
    expect(matchRoute('/')?.route.name).toBe('home');
    expect(matchRoute('/shop')?.route.name).toBe('shop');
    expect(matchRoute('/shop/')?.route.name).toBe('shop'); // trailing slash
    expect(matchRoute('/products/blue-jeans')).toMatchObject({
      route: { name: 'product' },
      params: { slug: 'blue-jeans' },
    });
    expect(matchRoute('/collections/summer')).toMatchObject({
      route: { name: 'collection' },
      params: { slug: 'summer' },
    });
    expect(matchRoute('/sale')).toMatchObject({
      route: { name: 'sale', template: '/collection.html' },
      params: { slug: 'sale' },
    });
    expect(matchRoute('/account/orders/123')).toMatchObject({
      route: { name: 'account-order' },
      params: { id: '123' },
    });
    expect(matchRoute('/order-confirmation/SF-1001')?.params.orderNumber).toBe('SF-1001');
    expect(matchRoute('/login')?.route.template).toBe('/auth.html');
    expect(matchRoute('/signup')?.route.template).toBe('/auth.html');
  });
  it('decodes params and rejects malformed ones', () => {
    expect(matchRoute('/products/a%20b')?.params.slug).toBe('a b');
    expect(matchRoute('/products/%E0%A4%A')).toBeNull();
  });
  it('returns null for unknown paths', () => {
    expect(matchRoute('/nope')).toBeNull();
    expect(matchRoute('/products')).toBeNull();
    expect(matchRoute('/products/a/b')).toBeNull();
  });
  it('builds paths and refuses missing params', () => {
    expect(buildPath('product', { slug: 'blue jeans' })).toBe('/products/blue%20jeans');
    expect(buildPath('shop')).toBe('/shop');
    expect(buildPath('home')).toBe('/');
    expect(() => buildPath('product')).toThrow(/slug/);
    expect(() => buildPath('nope')).toThrow(/Unknown route/);
    expect(normalizePath('//a///b/')).toBe('/a/b');
  });
});

describe('generated _redirects', () => {
  const text = buildRedirects();
  const rules = text.split('\n').filter((l) => l && !l.startsWith('#'));
  it('has one rule per rewritable route plus /admin', () => {
    const expected = ROUTES.filter((r) => r.rewrite !== false).length + 1;
    expect(rules).toHaveLength(expected);
  });
  it('writes Netlify format: pattern, template, status', () => {
    expect(rules).toContain('/products/:slug  /product.html  200');
    expect(rules).toContain('/sale  /collection.html  200');
    expect(rules).toContain('/account/orders/:id  /account.html  200');
    expect(rules).toContain('/404  /404.html  404');
    expect(rules).toContain('/admin  /admin/index.html  200');
  });
  it('does not rewrite the home page (index.html is served directly)', () => {
    expect(rules.some((r) => r.startsWith('/  '))).toBe(false);
  });
  it('every rule target exists on disk (so dev and production cannot disagree)', () => {
    for (const rule of rules) {
      const target = rule.split(/\s+/)[1];
      expect(existsSync(join(root, target)), target).toBe(true);
    }
  });
});

describe('html inputs for Vite (auto-glob)', () => {
  const inputs = findHtmlInputs(root);
  it('finds every route template plus the admin pages', () => {
    for (const route of ROUTES)
      expect(inputs[route.template.replace(/^\//, '').replace(/\.html$/, '')]).toBeTruthy();
    expect(inputs['admin/index']).toBeTruthy();
  });
  it('does not pick up files from node_modules, dist or src', () => {
    for (const key of Object.keys(inputs)) expect(key).not.toMatch(/node_modules|^dist|^src/);
  });
});
