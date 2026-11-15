// @path: supabase/functions/admin-support-reply/index.ts
// admin-support-reply: a staff reply to a support request. Only for staff with the permission support.manage who passed the second
// factor (checked by has_permission inside requirePermission).
// The rules (closed request refused, reply saved, status "waiting for customer", audit row) live in the database function
// admin_support_reply_for (migration 20261111000800), which runs as one transaction. THIS function only decides whether email is set up
// (emailConfigured(): provider, key and sender all set). If it is, ONE email_outbox row is queued and the email worker sends it later;
// the reply shows as "emailed" only after the worker marked it sent. If it is not, the reply is still saved (a signed-in customer can
// read it in their account) and is marked "not_sent": we never pretend an email went out.
//
// Input (JSON): { request_id: uuid, text: text 2..5000 }
// Output: { result: { request_id, message_id, status, email_status: 'queued' | 'not_sent' } }
// Errors: VALIDATION_FAILED, NOT_FOUND, FORBIDDEN, RATE_LIMITED, AUTH_REQUIRED.
// NOTE: no idempotency key, so a double click can save the reply twice; the browser must disable the button while sending.

import { handle, readJson } from '../_shared/http.ts';
import { requirePermission } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { emailConfigured } from '../_shared/email.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { fromDbError } from '../_shared/errors.ts';
import { parseText, parseUuid } from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req }) => {
    const actor = await requirePermission(req, 'support.manage');
    await enforceRateLimit('support-reply', [actor.id], 60, 600);
    const body = await readJson(req);

    const rpc = await adminClient().rpc('admin_support_reply_for', {
      p_actor: actor.id,
      p_request_id: parseUuid(body.request_id, 'request_id'),
      p_body: parseText(body.text, 'text', { min: 2, max: 5000 }),
      p_email_ready: emailConfigured(),
    });
    if (rpc.error) throw fromDbError(rpc.error);
    return { result: rpc.data };
  }),
);

// END OF FILE
