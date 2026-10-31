import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG_GROUPS } from '../../src/config/index.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lines = readFileSync(`${root}.env.example`, 'utf8').split('\n');
const vars = Object.fromEntries(
  lines
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1)])
);

// PART 3.1 "Environment variables", copied exactly.
const PUBLIC = [
  'VITE_BACKEND',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_SITE_URL',
  'VITE_STORAGE_PUBLIC_BUCKET',
  'VITE_RAZORPAY_KEY_ID',
  'VITE_CAPTCHA_SITE_KEY',
  'VITE_SENTRY_DSN',
];
const SERVER = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'CAPTCHA_SECRET_KEY',
  'EMAIL_PROVIDER',
  'EMAIL_API_KEY',
  'ORDER_ACCESS_TOKEN_SECRET',
];

describe('.env.example', () => {
  it('lists every variable from PART 3.1', () => {
    for (const name of [...PUBLIC, ...SERVER]) expect(vars, name).toHaveProperty(name);
  });
  it('contains placeholders only for keys and secrets', () => {
    for (const name of SERVER.filter((n) => n !== 'EMAIL_PROVIDER'))
      expect(vars[name]).toBe('SET_ONLY_AS_A_SERVER_SIDE_SECRET');
    expect(vars.VITE_SUPABASE_URL).toBe('YOUR_SUPABASE_PROJECT_URL');
    expect(vars.VITE_SUPABASE_ANON_KEY).toMatch(/^YOUR_/);
    expect(vars.VITE_RAZORPAY_KEY_ID).toMatch(/^YOUR_/);
  });
  it('has no real-looking secret anywhere', () => {
    const text = lines.join('\n');
    expect(text).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/); // JWTs
    expect(text).not.toMatch(/sb_secret_|rzp_(live|test)_[A-Za-z0-9]{6,}|sk_live|whsec_/);
  });
  it('browser variables all start with VITE_ and server secrets never do', () => {
    PUBLIC.forEach((n) => expect(n.startsWith('VITE_')).toBe(true));
    SERVER.forEach((n) => expect(n.startsWith('VITE_')).toBe(false));
  });
  it('every variable assertConfig checks is documented here', () => {
    for (const name of Object.values(CONFIG_GROUPS).flat()) expect(vars, name).toHaveProperty(name);
  });
  it('.gitignore keeps real env files out but tracks .env.example', () => {
    const ignore = readFileSync(`${root}.gitignore`, 'utf8').split('\n');
    expect(ignore).toContain('.env');
    expect(ignore).toContain('.env.*');
    expect(ignore).toContain('!.env.example');
    expect(ignore).toContain('node_modules/');
    expect(ignore).toContain('dist/');
  });
});
