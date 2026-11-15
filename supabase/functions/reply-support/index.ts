// reply-support: a signed-in customer adds a message to THEIR OWN support request. All rules live in the database function
// reply_ticket_tx (045): someone else's ticket -> NOT_FOUND, a closed ticket -> VALIDATION_FAILED, a reply puts the ticket back to
// "pending_staff" and notifies staff. Guests have no account, so they answer by email (not through this function).
//
// Input (JSON): { ticket_id: uuid, text: text 2..2000, attachment_paths?: text[] (max 3, files already uploaded to the private support-files bucket) }
// Output: { result: { ticket_id, message_id, status } }
// Errors: VALIDATION_FAILED, NOT_FOUND, RATE_LIMITED, AUTH_REQUIRED.
// NOTE: no idempotency key (the table function has none), so a double click can send the reply twice; the browser must disable the button while sending.
// ASSUMED (not checked): the bucket path layout of support-files is not verified here, only length and shape.

import { handle, readJson } from '../_shared/http.ts';
import { requireUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { asObject, parseText, parseUuid } from '../_shared/validate.ts';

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
    const user = await requireUser(req);
    await enforceRateLimit('reply-support', [user.id], 20, 3600);

    const body = asObject(await readJson(req));

    const { data, error } = await adminClient().rpc('reply_ticket_tx', {
      p_ticket_id: parseUuid(body.ticket_id, 'ticket_id'),
      p_user_id: user.id,
      p_body: parseText(body.text, 'text', { min: 2, max: 2000 }),
      p_attachment_paths: parseAttachmentPaths(body.attachment_paths),
    });
    if (error) throw fromDbError(error);
    return { result: data };
  }),
);

// END OF FILE
