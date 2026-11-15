// submit-support: opens a support request (contact form). Guests and signed-in customers.
// Guests: CAPTCHA (when TURNSTILE_SECRET_KEY is set, see captcha.ts) and a limit of 5 requests per hour per IP.
// Signed-in: no CAPTCHA, limit of 10 per hour per user. All other rules live in the database function create_ticket_tx (045).
// An order number is linked only when the order belongs to the caller (guest: same email); otherwise it is silently ignored.
//
// Input (JSON): { idempotency_key: uuid, name: text <= 100, email: text, phone?: text, subject: text <= 200,
//                 category: general|order|payment|shipping|return|product|account|other,
//                 order_number?: text, message: text (10 to 2000), attachment_paths?: text[] (max 3),
//                 captcha_token?: text (guests) }
// Output: { result: { ticket_id, ticket_number, created } }
// Errors: VALIDATION_FAILED, RATE_LIMITED, NETWORK (CAPTCHA service down).
// ASSUMED (not checked): the client IP is read from x-forwarded-for / cf-connecting-ip here, because I have not seen http.ts.

import { handle, readJson } from '../_shared/http.ts';
import { optionalUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { verifyCaptcha } from '../_shared/captcha.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { asObject, parseEmail, parseText, parseUuid } from '../_shared/validate.ts';

const CATEGORIES = ['general', 'order', 'payment', 'shipping', 'return', 'product', 'account', 'other'];

function clientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip');
  if (cf) return cf.trim().slice(0, 64);
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim().slice(0, 64) || 'unknown';
  return 'unknown';
}

function parseCategory(value: unknown): string {
  if (typeof value !== 'string' || !CATEGORIES.includes(value)) {
    throw new AppError('VALIDATION_FAILED', 'Please choose what your request is about.', { field: 'category' });
  }
  return value;
}

function parseAttachmentPaths(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 3) {
    throw new AppError('VALIDATION_FAILED', 'You can attach up to 3 files.', { field: 'attachment_paths' });
  }
  return value.map((p) => {
    if (typeof p !== 'string' || p.length === 0 || p.length > 300 || p.includes('..') || !/^[A-Za-z0-9._\/-]+$/.test(p)) {
      throw new AppError('VALIDATION_FAILED', 'An attachment is not valid.', { field: 'attachment_paths' });
    }
    return p;
  });
}

Deno.serve(
  handle(async ({ req }) => {
    const ip = clientIp(req);
    const user = await optionalUser(req);

    if (user) {
      await enforceRateLimit('submit-support-user', [user.id], 10, 3600);
    } else {
      await enforceRateLimit('submit-support-ip', [ip], 5, 3600);
    }

    const body = asObject(await readJson(req));

    if (!user) await verifyCaptcha(body.captcha_token, ip);

    const email = parseEmail(body.email ?? user?.email ?? '');
    const orderNumberRaw = parseText(body.order_number, 'order_number', { max: 32, optional: true });

    const { data, error } = await adminClient().rpc('create_ticket_tx', {
      p_idempotency_key: parseUuid(body.idempotency_key, 'idempotency_key'),
      p_user_id: user ? user.id : null,
      p_name: parseText(body.name, 'name', { max: 100 }),
      p_email: email,
      p_phone: parseText(body.phone, 'phone', { max: 20, optional: true }),
      p_subject: parseText(body.subject, 'subject', { max: 200 }),
      p_category: parseCategory(body.category),
      p_order_number: orderNumberRaw,
      p_body: parseText(body.message, 'message', { min: 10, max: 2000 }),
      p_attachment_paths: parseAttachmentPaths(body.attachment_paths),
    });
    if (error) throw fromDbError(error);
    return { result: data };
  }),
);

// END OF FILE
