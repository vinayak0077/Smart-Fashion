// @path: tests/unit/audit-headers.test.js
import { describe, it, expect } from 'vitest';
import { auditHeaders, parseHeadersFile, parseCsp } from '../../scripts/audit-headers.mjs';
import { buildHeaders } from '../../scripts/hosting.mjs';

const good = buildHeaders({ supabaseOrigin: 'https://abc.supabase.co' }).text;

describe('parsers', () => {
  it('parses blocks and CSP', () => {
    const blocks = parseHeadersFile('# c\n/*\n  A: 1\n  B: x: y\n\n/admin/*\n  C: 3\n');
    expect(blocks).toHaveLength(2);
    expect(blocks[0].headers.b).toBe('x: y');
    expect(parseCsp("default-src 'self'; img-src 'self' data:")['img-src']).toEqual(["'self'", 'data:']);
  });
});

describe('auditHeaders', () => {
  it('passes the real generated headers', () => {
    const r = auditHeaders(good);
    expect(r.errors).toEqual([]);
  });
  it('fails when the Supabase address is still a placeholder', () => {
    const r = auditHeaders(buildHeaders({ supabaseOrigin: null }).text);
    expect(r.errors.some((e) => e.includes('placeholder'))).toBe(true);
  });
  it('fails on unsafe-inline and unsafe-eval in script-src', () => {
    const bad = good.replace("script-src 'self'", "script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    const r = auditHeaders(bad);
    expect(r.errors.some((e) => e.includes("'unsafe-inline'"))).toBe(true);
    expect(r.errors.some((e) => e.includes("'unsafe-eval'"))).toBe(true);
  });
  it('fails on a wildcard source', () => {
    const r = auditHeaders(good.replace("img-src 'self'", "img-src * 'self'"));
    expect(r.errors.some((e) => e.includes('"*"'))).toBe(true);
  });
  it('fails when frame-ancestors is loosened', () => {
    const r = auditHeaders(good.replaceAll("frame-ancestors 'none'", "frame-ancestors 'self'"));
    expect(r.errors.some((e) => e.includes('frame-ancestors'))).toBe(true);
  });
  it('fails when the admin rule lists a payment origin', () => {
    const idx = good.indexOf('/admin/*');
    const bad = good.slice(0, idx) + good.slice(idx).replace("script-src 'self'", "script-src 'self' https://checkout.razorpay.com");
    const r = auditHeaders(bad);
    expect(r.errors.some((e) => e.startsWith('/admin/*'))).toBe(true);
  });
  it('fails when a rule or header is missing', () => {
    expect(auditHeaders('').errors).toHaveLength(1);
    const noAdmin = good.split('/admin/*')[0];
    expect(auditHeaders(noAdmin).errors.some((e) => e.includes('/admin/*'))).toBe(true);
    const noSniff = good.replaceAll('X-Content-Type-Options: nosniff', 'X-Foo: 1');
    expect(auditHeaders(noSniff).errors.some((e) => e.includes('nosniff'))).toBe(true);
  });
});
// END OF FILE
