/**
 * src/config/index.js  -  the ONLY file in the browser code that reads environment variables
 * (decision D01). Every other file imports from here.
 *
 * assertConfig() returns a list of problems. Each problem has the variable NAME and a reason,
 * and never the value, so it is safe to show on screen. An empty list means "configured".
 */

/** Groups of variables. A page asks only for the groups it needs. */
export const CONFIG_GROUPS = Object.freeze({
  core: [
    'VITE_BACKEND',
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_ANON_KEY',
    'VITE_SITE_URL',
    'VITE_STORAGE_PUBLIC_BUCKET',
  ],
  payments: ['VITE_RAZORPAY_KEY_ID'],
  captcha: ['VITE_CAPTCHA_SITE_KEY'],
});

const URL_VARIABLES = new Set(['VITE_SUPABASE_URL', 'VITE_SITE_URL']);
const SUPPORTED_BACKENDS = new Set(['supabase']);

/** True when a value is empty or is one of the placeholders from .env.example. */
export function isPlaceholder(value) {
  if (value === undefined || value === null) return true;
  const text = String(value).trim();
  return text === '' || /^YOUR_/i.test(text) || /^SET_ONLY_/i.test(text) || text === 'OPTIONAL';
}

function isValidWebUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Decode the middle part of a JWT without verifying it (only to spot a wrong key). */
function readJwtRole(token) {
  try {
    const part = String(token).split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json).role ?? null;
  } catch {
    return null;
  }
}

/** A Supabase SECRET key must never be placed in browser configuration. */
export function looksLikeServiceRoleKey(value) {
  const text = String(value || '');
  return text.startsWith('sb_secret_') || readJwtRole(text) === 'service_role';
}

/**
 * @param {{ groups?: Array<keyof typeof CONFIG_GROUPS>, env?: Record<string, unknown> }} [options]
 * @returns {Array<{ name: string, reason: 'missing'|'placeholder'|'invalid-url'|'unsupported-value'|'secret-exposed-to-browser' }>}
 */
export function assertConfig({ groups = ['core'], env = import.meta.env } = {}) {
  const problems = [];

  for (const group of groups) {
    for (const name of CONFIG_GROUPS[group] ?? []) {
      const value = env[name];
      if (value === undefined || String(value).trim() === '') {
        problems.push({ name, reason: 'missing' });
      } else if (isPlaceholder(value)) {
        problems.push({ name, reason: 'placeholder' });
      } else if (URL_VARIABLES.has(name) && !isValidWebUrl(value)) {
        problems.push({ name, reason: 'invalid-url' });
      } else if (name === 'VITE_BACKEND' && !SUPPORTED_BACKENDS.has(String(value))) {
        problems.push({ name, reason: 'unsupported-value' });
      }
    }
  }

  // Safety net (always on): secrets must never be exposed to the browser.
  for (const name of Object.keys(env)) {
    if (/^VITE_.*(SECRET|SERVICE_ROLE|PRIVATE)/i.test(name)) {
      problems.push({ name, reason: 'secret-exposed-to-browser' });
    }
  }
  if (
    !isPlaceholder(env.VITE_SUPABASE_ANON_KEY) &&
    looksLikeServiceRoleKey(env.VITE_SUPABASE_ANON_KEY)
  ) {
    problems.push({ name: 'VITE_SUPABASE_ANON_KEY', reason: 'secret-exposed-to-browser' });
  }
  return problems;
}

/**
 * The validated public configuration. Call assertConfig() first; this does not validate.
 * @param {Record<string, unknown>} [env]
 */
export function getConfig(env = import.meta.env) {
  const text = (name) => (isPlaceholder(env[name]) ? '' : String(env[name]).trim());
  return Object.freeze({
    backend: text('VITE_BACKEND'),
    supabaseUrl: text('VITE_SUPABASE_URL'),
    supabaseAnonKey: text('VITE_SUPABASE_ANON_KEY'),
    siteUrl: text('VITE_SITE_URL').replace(/\/+$/, ''),
    storagePublicBucket: text('VITE_STORAGE_PUBLIC_BUCKET'),
    razorpayKeyId: text('VITE_RAZORPAY_KEY_ID'),
    captchaSiteKey: text('VITE_CAPTCHA_SITE_KEY'),
    sentryDsn: text('VITE_SENTRY_DSN'),
  });
}
