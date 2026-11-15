// Reads secrets and settings for Edge Functions.
// Supabase fills SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY automatically.
// Everything else (Razorpay, Turnstile, allowed websites) YOU set with `supabase secrets set` (see supabase/functions/DEPLOY.md).
// A missing secret never crashes with a stack trace: the caller gets CONFIG_MISSING, and the server log names the secret
// (never its value).

import { AppError } from './errors.ts';

type DenoLike = { env: { get(name: string): string | undefined } };

/** The value, or undefined when it is not set or still a placeholder such as YOUR_KEY or SET_ONLY_AS_A_SERVER_SIDE_SECRET. */
export function getEnv(name: string): string | undefined {
  const deno = (globalThis as unknown as { Deno?: DenoLike }).Deno;
  const raw = deno?.env.get(name);
  if (!raw) return undefined;
  const value = raw.trim();
  if (!value || /^(YOUR_|SET_ONLY|PLACEHOLDER|OPTIONAL$)/i.test(value)) return undefined;
  return value;
}

export function requireEnv(name: string): string {
  const value = getEnv(name);
  if (!value) {
    console.error(JSON.stringify({ level: 'error', where: 'env', message: `secret ${name} is not set` }));
    throw new AppError('CONFIG_MISSING');
  }
  return value;
}

/** Websites allowed to call the functions from a browser: ALLOWED_ORIGINS (comma separated) and SITE_URL. */
export function allowedOrigins(): string[] {
  const list = [...(getEnv('ALLOWED_ORIGINS') || '').split(','), getEnv('SITE_URL') || '']
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return [...new Set(list)];
}

export function razorpayConfigured(): boolean {
  return Boolean(getEnv('RAZORPAY_KEY_ID') && getEnv('RAZORPAY_KEY_SECRET'));
}

// END OF FILE
