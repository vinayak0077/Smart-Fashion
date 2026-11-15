// submit-support: opens a support request (contact form). Works for guests and signed-in customers. Rules live in the database
// function create_ticket_tx (045): an order number is linked ONLY when it really belongs to this person (a signed-in customer's own
// order, or a guest whose email matches the order), otherwise it is silently ignored. Same idempotency key twice -> the same ticket.
//
// Guests: CAPTCHA (when TURNSTILE_SECRET_KEY is set) and NO attachments (guests cannot upload to the private bucket).
// Signed-in customers skip the CAPTCHA.
//
// Input (JSON): { name, email, phone?, category, subject (<= 200), order_number?, message (10..2000),
//                 attachment_paths?: text[] (max 3, signed-in only), idempotency_key: uuid, captcha_token?: text }
//   category is one of: general, order, payment, shipping, return, product, account, other (the browser maps its 9 types, see support-form-state.js).
// Output: { result: { ticket_id, ticket_number, created } }
// Errors: VALIDATION_FAILED, RATE_LIMITED, NETWORK (CAPTCHA service unreachable).
// NOT DONE HERE: no confirmation email is queued (email templates are not written for support yet).
// ASSUMED (auth.ts not seen): optionalUser(req) returns an object with .id, or null for a guest; clientIp(req) returns a string.

import { clientIp, handle, readJson } from '../_shared/http.ts';
import { optionalUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { verifyCaptcha } from '../_shared/captcha.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { asObject, parseEmail, parseOrderNumber, parsePhone, parseText, parseUuid } from '../_shared/validate.ts';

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
    const user = await optionalUser(req);
    const ip = clientIp(req);
    const body = asObject(await readJson(req));

    const email = parseEmail(body.email);
    // Limits first (cheap), then the CAPTCHA for guests.
    await enforceRateLimit('submit-support', [user ? user.id : ip], 5, 3600);
    if (!user) {
      await enforceRateLimit('submit-support-email', [email], 5, 3600);
      await verifyCaptcha(body.captcha_token, ip);
    }

    const attachments = parseAttachmentPaths(body.attachment_paths);
    if (!user && attachments.length > 0) {
      throw new AppError('VALIDATION_FAILED', 'Please sign in to attach files.', { field: 'attachment_paths' });
    }

    const phoneGiven = typeof body.phone === 'string' && body.phone.trim() !== '';
    const orderGiven = typeof body.order_number === 'string' && body.order_number.trim() !== '';

    const { data, error } = await adminClient().rpc('create_ticket_tx', {
      p_idempotency_key: parseUuid(body.idempotency_key, 'idempotency_key'),
      p_user_id: user ? user.id : null,
      p_name: parseText(body.name, 'name', { max: 100 }),
      p_email: email,
      p_phone: phoneGiven ? parsePhone(body.phone) : null,
      p_subject: parseText(body.subject, 'subject', { max: 200 }),
      p_category: parseText(body.category, 'category', { max: 20 }),
      p_order_number: orderGiven ? parseOrderNumber(body.order_number) : null,
      p_body: parseText(body.message, 'message', { min: 10, max: 2000 }),
      p_attachment_paths: attachments,
    });
    if (error) throw fromDbError(error);
    return { result: data };
  }),
);

// END OF FILE
