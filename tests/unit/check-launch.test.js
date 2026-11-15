// @path: tests/unit/check-launch.test.js
import { describe, it, expect } from 'vitest';
import { checkLaunch, parseEnv, BRAND_FILES, BLOCKED_IN_ROBOTS } from '../../scripts/check-launch.mjs';

const ROBOTS = BLOCKED_IN_ROBOTS.map((p) => `Disallow: ${p}/`).join('\n') + '\nSitemap: https://shop.test/sitemap.xml\n';

function makeIo(overrides = {}) {
  const files = {
    ...Object.fromEntries(BRAND_FILES.map((f) => [f, 'x'])),
    'public/robots.txt': ROBOTS,
    'index.html': '<html><title>Home</title></html>',
    'dist/_headers': '/*\n  X: 1\n',
    'dist/index.html': '<html></html>',
    ...overrides,
  };
  for (const k of Object.keys(files)) if (files[k] === null) delete files[k];
  return {
    exists: (p) => p in files,
    read: (p) => files[p],
    listHtml: () => Object.keys(files).filter((f) => f.endsWith('.html') && !f.startsWith('dist/')),
  };
}
const env = { VITE_SITE_URL: 'https://shop.test', VITE_SUPABASE_URL: 'https://abc.supabase.co' };

describe('checkLaunch', () => {
  it('passes a clean project', () => {
    expect(checkLaunch(makeIo(), env).errors).toEqual([]);
  });
  it('flags missing or placeholder env', () => {
    expect(checkLaunch(makeIo(), {}).errors).toHaveLength(2);
    expect(checkLaunch(makeIo(), { ...env, VITE_SITE_URL: 'http://shop.test' }).errors[0]).toMatch(/https/);
    expect(checkLaunch(makeIo(), { ...env, VITE_SUPABASE_URL: 'https://YOUR_PROJECT_REF.supabase.co' }).errors).toHaveLength(1);
  });
  it('flags placeholder pages and the components test page', () => {
    const io = makeIo({ 'cart.html': '<script src="/src/pages/placeholder.js"></script>', 'components-test.html': '<html></html>' });
    const e = checkLaunch(io, env).errors;
    expect(e.some((m) => m.startsWith('cart.html'))).toBe(true);
    expect(e.some((m) => m.startsWith('components-test.html'))).toBe(true);
  });
  it('flags missing brand files', () => {
    const e = checkLaunch(makeIo({ 'public/brand/logo.svg': null }), env).errors;
    expect(e).toEqual(['Missing brand file: public/brand/logo.svg']);
  });
  it('flags noindex on public pages only', () => {
    const noidx = '<meta name="robots" content="noindex, nofollow">';
    expect(checkLaunch(makeIo({ 'index.html': noidx }), env).errors[0]).toMatch(/index\.html.*noindex/);
    expect(checkLaunch(makeIo({ '404.html': noidx }), env).errors).toEqual([]);
  });
  it('checks robots.txt', () => {
    expect(checkLaunch(makeIo({ 'public/robots.txt': null }), env).errors[0]).toMatch(/missing/);
    const r = checkLaunch(makeIo({ 'public/robots.txt': 'Disallow: /admin/\n' }), env);
    expect(r.errors.some((m) => m.includes('/checkout'))).toBe(true);
    expect(r.warnings.some((m) => m.includes('Sitemap'))).toBe(true);
  });
  it('flags placeholders left in the build output', () => {
    const io = makeIo({ 'dist/_headers': 'https://YOUR_PROJECT_REF.supabase.co', 'dist/index.html': 'YOUR_WEBSITE_URL' });
    expect(checkLaunch(io, env).errors).toHaveLength(2);
  });
  it('warns (not fails) when there is no build yet', () => {
    const r = checkLaunch(makeIo({ 'dist/_headers': null, 'dist/index.html': null }), env);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(1);
  });
});

describe('parseEnv', () => {
  it('reads KEY=VALUE lines and strips quotes', () => {
    expect(parseEnv('# c\nA=1\nB="two"\n')).toEqual({ A: '1', B: 'two' });
  });
});
// END OF FILE
