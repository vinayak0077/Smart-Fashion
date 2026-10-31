import { describe, it, expect } from 'vitest';
import {
  assertConfig,
  getConfig,
  isPlaceholder,
  looksLikeServiceRoleKey,
} from '../../src/config/index.js';
import { getFeatures } from '../../src/config/features.js';

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const jwt = (role) => `${b64url({ alg: 'HS256' })}.${b64url({ role })}.signature`;

const good = {
  VITE_BACKEND: 'supabase',
  VITE_SUPABASE_URL: 'https://abcdefgh.supabase.co',
  VITE_SUPABASE_ANON_KEY: jwt('anon'),
  VITE_SITE_URL: 'https://shop.example.com/',
  VITE_STORAGE_PUBLIC_BUCKET: 'product-images',
  VITE_RAZORPAY_KEY_ID: 'rzp_test_abc123',
  VITE_CAPTCHA_SITE_KEY: '0x4AAAAAAAtest',
};

describe('assertConfig', () => {
  it('returns no problems for a complete configuration', () => {
    expect(assertConfig({ env: good })).toEqual([]);
    expect(assertConfig({ env: good, groups: ['core', 'payments', 'captcha'] })).toEqual([]);
  });
  it('lists every missing core variable by NAME', () => {
    const problems = assertConfig({ env: {} });
    expect(problems.map((p) => p.name).sort()).toEqual(
      [
        'VITE_BACKEND',
        'VITE_SITE_URL',
        'VITE_STORAGE_PUBLIC_BUCKET',
        'VITE_SUPABASE_ANON_KEY',
        'VITE_SUPABASE_URL',
      ].sort()
    );
    expect(problems.every((p) => p.reason === 'missing')).toBe(true);
  });
  it('treats the .env.example placeholders as not configured', () => {
    const env = {
      ...good,
      VITE_SUPABASE_URL: 'YOUR_SUPABASE_PROJECT_URL',
      VITE_SITE_URL: 'YOUR_WEBSITE_URL',
    };
    expect(assertConfig({ env })).toEqual([
      { name: 'VITE_SUPABASE_URL', reason: 'placeholder' },
      { name: 'VITE_SITE_URL', reason: 'placeholder' },
    ]);
  });
  it('flags invalid URLs and unsupported backends', () => {
    expect(assertConfig({ env: { ...good, VITE_SUPABASE_URL: 'not a url' } })).toEqual([
      { name: 'VITE_SUPABASE_URL', reason: 'invalid-url' },
    ]);
    expect(assertConfig({ env: { ...good, VITE_BACKEND: 'firebase' } })).toEqual([
      { name: 'VITE_BACKEND', reason: 'unsupported-value' },
    ]);
  });
  it('only asks for the groups a page needs', () => {
    const env = { ...good, VITE_RAZORPAY_KEY_ID: '' };
    expect(assertConfig({ env })).toEqual([]);
    expect(assertConfig({ env, groups: ['core', 'payments'] })).toEqual([
      { name: 'VITE_RAZORPAY_KEY_ID', reason: 'missing' },
    ]);
  });
  it('SAFETY: flags secrets exposed to the browser', () => {
    const env = { ...good, VITE_RAZORPAY_KEY_SECRET: 'x', VITE_SUPABASE_SERVICE_ROLE_KEY: 'y' };
    const names = assertConfig({ env })
      .filter((p) => p.reason === 'secret-exposed-to-browser')
      .map((p) => p.name);
    expect(names.sort()).toEqual(['VITE_RAZORPAY_KEY_SECRET', 'VITE_SUPABASE_SERVICE_ROLE_KEY']);
  });
  it('SAFETY: flags a service-role key pasted into the anon-key variable', () => {
    for (const key of [jwt('service_role'), 'sb_secret_abc123']) {
      expect(assertConfig({ env: { ...good, VITE_SUPABASE_ANON_KEY: key } })).toEqual([
        { name: 'VITE_SUPABASE_ANON_KEY', reason: 'secret-exposed-to-browser' },
      ]);
    }
    expect(looksLikeServiceRoleKey(jwt('anon'))).toBe(false);
    expect(looksLikeServiceRoleKey('sb_publishable_abc')).toBe(false);
  });
  it('never puts a value into the problem list', () => {
    const secret = 'sb_secret_SUPER_PRIVATE_VALUE';
    const text = JSON.stringify(assertConfig({ env: { ...good, VITE_SUPABASE_ANON_KEY: secret } }));
    expect(text).not.toContain('SUPER_PRIVATE_VALUE');
  });
});

describe('getConfig / features', () => {
  it('trims the site URL and hides placeholders', () => {
    const config = getConfig({ ...good, VITE_SENTRY_DSN: 'OPTIONAL' });
    expect(config.siteUrl).toBe('https://shop.example.com');
    expect(config.sentryDsn).toBe('');
    expect(Object.isFrozen(config)).toBe(true);
  });
  it('turns features on only when their key is real', () => {
    expect(getFeatures(good)).toEqual({ online: true, captcha: true, monitoring: false });
    expect(getFeatures({ VITE_RAZORPAY_KEY_ID: 'YOUR_RAZORPAY_KEY_ID' })).toEqual({
      online: false,
      captcha: false,
      monitoring: false,
    });
    expect(isPlaceholder('SET_ONLY_AS_A_SERVER_SIDE_SECRET')).toBe(true);
  });
});
