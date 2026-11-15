// @path: src/admin/lib/integration-guide.js
// Integrations (Phase 8-N): guidance only. Names which secret goes where and how to set it.
// This file holds NAMES, never values. The browser cannot read Edge Function secrets, so the page
// cannot say "set" or "missing": it says what to do and how to check (honest, no fake status).

export const INTEGRATIONS = [
  {
    id: 'supabase',
    name: 'Supabase (database, login, storage)',
    purpose: 'Stores all data, signs people in, keeps images.',
    publicNames: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'],
    secretNames: ['SUPABASE_SERVICE_ROLE_KEY (only inside Edge Functions; Supabase adds it for you)'],
    whereToSet: 'Public names go in `.env.local` and in your hosting settings. The service-role key is never copied anywhere.',
    howToCheck: 'Open the site and sign in. If login works, the public names are right.'
  },
  {
    id: 'razorpay',
    name: 'Razorpay (online payments)',
    purpose: 'Takes card, UPI and net banking payments and confirms them by webhook.',
    publicNames: ['VITE_RAZORPAY_KEY_ID'],
    secretNames: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'],
    whereToSet: 'Terminal: `supabase secrets set RAZORPAY_KEY_ID=... RAZORPAY_KEY_SECRET=... RAZORPAY_WEBHOOK_SECRET=...` (use TEST keys until launch). Add the webhook address in the Razorpay dashboard.',
    howToCheck: 'Place a TEST order and pay online. It should become Paid on the Payments page.'
  },
  {
    id: 'email',
    name: 'Email provider (Resend)',
    purpose: 'Sends order, shipping and support emails that wait in the outbox.',
    publicNames: [],
    secretNames: ['EMAIL_API_KEY', 'EMAIL_FROM'],
    whereToSet: 'Terminal: `supabase secrets set EMAIL_API_KEY=... EMAIL_FROM=...`',
    howToCheck: 'Place a test order. The email should leave the outbox (status sent) within a few minutes.'
  },
  {
    id: 'captcha',
    name: 'Cloudflare Turnstile (spam check)',
    purpose: 'Stops bots on sign-up and contact forms.',
    publicNames: ['VITE_TURNSTILE_SITE_KEY'],
    secretNames: ['TURNSTILE_SECRET_KEY'],
    whereToSet: 'Site key in `.env.local` and hosting; secret with `supabase secrets set TURNSTILE_SECRET_KEY=...`',
    howToCheck: 'Open the sign-up page: the check box should appear.'
  },
  {
    id: 'google',
    name: 'Google sign-in (optional)',
    purpose: 'Lets customers sign in with Google.',
    publicNames: [],
    secretNames: ['Google client ID and secret (entered in Supabase, Authentication, Providers)'],
    whereToSet: 'Supabase dashboard, Authentication, Providers, Google. Never in this site.',
    howToCheck: 'The Google button on the login page should sign you in.'
  }
];

export function getIntegration(id) { return INTEGRATIONS.find((i) => i.id === id) || null; }

// Safety check used by tests: no line may look like a real secret value.
export function looksLikeSecretValue(text) {
  const t = String(text ?? '');
  return /\b(rzp_(test|live)_[A-Za-z0-9]{6,}|sk_(live|test)_[A-Za-z0-9]{6,}|eyJ[A-Za-z0-9_-]{20,}|re_[A-Za-z0-9]{16,})/.test(t);
}
// END OF FILE
