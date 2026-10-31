import { describe, it, expect } from 'vitest';
import { buildHeaders, parseSupabaseOrigin } from '../../scripts/hosting.mjs';

describe('generated _headers', () => {
  const { text, warnings } = buildHeaders({ supabaseOrigin: 'https://abc.supabase.co' });
  const block = (path) =>
    text.split(/\n\n/).find(
      (b) =>
        b
          .trim()
          .split('\n')
          .find((l) => !l.startsWith('#'))
          ?.trim() === path
    );

  it('has no warnings when the Supabase origin is known', () => {
    expect(warnings).toEqual([]);
  });
  it('storefront CSP follows PART 3.1', () => {
    const csp = block('/*');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain('https://checkout.razorpay.com');
    expect(csp).toContain('https://challenges.cloudflare.com');
    expect(csp).toContain("img-src 'self' data: https://abc.supabase.co");
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain('X-Content-Type-Options: nosniff');
    expect(csp).toContain('Referrer-Policy: strict-origin-when-cross-origin');
    expect(csp).toContain('Permissions-Policy:');
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
  });
  it('admin CSP is stricter: no payment or CAPTCHA origins, no frames; and repeats all headers', () => {
    const admin = block('/admin/*');
    expect(admin).toContain("script-src 'self';");
    expect(admin).not.toMatch(/razorpay|cloudflare/);
    expect(admin).toContain("frame-src 'none'");
    expect(admin).toContain('X-Content-Type-Options: nosniff');
    expect(admin).toContain('Referrer-Policy:');
  });
  it('caches only hashed build assets forever', () => {
    expect(block('/assets/*')).toContain('immutable');
  });
  it('warns loudly (and uses a fake origin) when the Supabase URL is not set', () => {
    const result = buildHeaders({ supabaseOrigin: null });
    expect(result.warnings[0]).toMatch(/VITE_SUPABASE_URL/);
    expect(result.text).toContain('YOUR_PROJECT_REF.supabase.co');
  });
  it('parses Supabase origins safely', () => {
    expect(parseSupabaseOrigin('https://abc.supabase.co/rest/v1')).toBe('https://abc.supabase.co');
    expect(parseSupabaseOrigin('http://127.0.0.1:54321')).toBe('http://127.0.0.1:54321');
    for (const bad of [
      undefined,
      '',
      'YOUR_SUPABASE_PROJECT_URL',
      'nonsense',
      'javascript:alert(1)',
    ])
      expect(parseSupabaseOrigin(bad)).toBeNull();
  });
});
