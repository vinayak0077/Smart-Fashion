// Cloudflare Turnstile check (DECISIONS_LOG P0-10).
// If TURNSTILE_SECRET_KEY is NOT set, the check is skipped and the result says so ({ checked: false }) and the log names it.
// If it IS set, a missing or wrong token is refused. Never pretend a check happened when it did not.

import { AppError } from './errors.ts';
import { getEnv } from './env.ts';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function captchaConfigured(): boolean {
  return Boolean(getEnv('TURNSTILE_SECRET_KEY'));
}

export async function verifyCaptcha(token: unknown, ip: string): Promise<{ checked: boolean }> {
  const secret = getEnv('TURNSTILE_SECRET_KEY');
  if (!secret) {
    console.warn(JSON.stringify({ level: 'warn', where: 'captcha', message: 'TURNSTILE_SECRET_KEY not set: CAPTCHA check skipped' }));
    return { checked: false };
  }
  if (typeof token !== 'string' || token.length < 10 || token.length > 4096) {
    throw new AppError('VALIDATION_FAILED', 'Please complete the security check.', { field: 'captcha_token' });
  }
  const form = new URLSearchParams({ secret, response: token });
  if (ip && ip !== 'unknown') form.set('remoteip', ip);

  let result: { success?: boolean };
  try {
    const res = await fetch(VERIFY_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new AppError('NETWORK');
    result = await res.json();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('NETWORK');
  }
  if (result.success !== true) {
    throw new AppError('VALIDATION_FAILED', 'The security check failed. Please try again.', { field: 'captcha_token' });
  }
  return { checked: true };
}

// END OF FILE
