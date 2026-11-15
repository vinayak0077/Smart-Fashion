// send-email: the outbox worker (D20). Sends the emails waiting in email_outbox, a few at a time.
// NOT for browsers and NOT for signed-in users: the caller must send the header  x-worker-secret: <EMAIL_WORKER_SECRET>.
// Run it on a timer (Supabase dashboard: Integrations, Cron, "Supabase Edge Function", every 1 or 5 minutes) or by hand with curl.
// Deploy it with --no-verify-jwt (the secret header is the check), see DEPLOY.md notes in the final report.
//
// Secrets: EMAIL_WORKER_SECRET (you invent a long random value), EMAIL_PROVIDER, EMAIL_API_KEY, EMAIL_FROM (see _shared/email.ts).
// If email is not configured, nothing is claimed: queued emails simply wait, and the answer says configured:false.
// An email row becomes 'sent' only after the provider accepted it. Up to 5 attempts, with waits of 5, 20, 45 and 80 minutes in between.
//
// Input (JSON, optional): { limit?: 1..25 }      Output: { configured, claimed, sent, retried, failed, skipped }
// The answer and the log never contain email addresses or message text.

import { handle } from '../_shared/http.ts';
import { adminClient } from '../_shared/clients.ts';
import { requireEnv } from '../_shared/env.ts';
import { timingSafeEqual } from '../_shared/crypto.ts';
import { AppError, fromDbError, logError } from '../_shared/errors.ts';
import { isEmail } from '../_shared/validate.ts';
import { emailConfigured, renderEmail, sendEmail, EmailSendError } from '../_shared/email.ts';

type Claimed = { id: string; template: string; to_email: string; payload: unknown; attempts: number };
type Outcome = 'sent' | 'retry' | 'failed' | 'skipped';

async function readLimit(req: Request): Promise<number> {
  const text = await req.text();
  if (text.length === 0 || text.length > 1024) return 10;
  try {
    const parsed = JSON.parse(text) as { limit?: unknown };
    const n = parsed && typeof parsed === 'object' ? parsed.limit : undefined;
    return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 25 ? n : 10;
  } catch {
    return 10;
  }
}

Deno.serve(
  handle(
    async ({ req, requestId }) => {
      const expected = requireEnv('EMAIL_WORKER_SECRET');
      if (!timingSafeEqual(expected, req.headers.get('x-worker-secret') || '')) throw new AppError('FORBIDDEN');

      const counts = { configured: true, claimed: 0, sent: 0, retried: 0, failed: 0, skipped: 0 };
      if (!emailConfigured()) return { ...counts, configured: false };

      const db = adminClient();
      const claim = await db.rpc('email_outbox_claim', { p_limit: await readLimit(req) });
      if (claim.error) throw fromDbError(claim.error);
      const rows = (Array.isArray(claim.data) ? claim.data : []) as Claimed[];
      counts.claimed = rows.length;

      for (const row of rows) {
        let outcome: Outcome;
        let note: string | null = null;
        try {
          if (!isEmail(row.to_email)) throw new EmailSendError('The recipient address is not valid.', false);
          const mail = renderEmail(row.template, row.payload);
          await sendEmail({ to: row.to_email, subject: mail.subject, html: mail.html, text: mail.text, idempotencyKey: row.id });
          outcome = 'sent';
        } catch (err) {
          if (err instanceof EmailSendError) {
            outcome = err.retryable && row.attempts < 5 ? 'retry' : 'failed';
            note = err.message;
          } else {
            outcome = row.attempts < 5 ? 'retry' : 'failed';
            note = 'An unexpected error stopped this email.';
            logError(requestId, 'send-email.row', err);
          }
        }
        const done = await db.rpc('email_outbox_complete', { p_id: row.id, p_outcome: outcome, p_error: note });
        if (done.error) {
          // The mail may have been sent but the row could not be updated: the same idempotency key protects against a double send on the next try.
          logError(requestId, 'send-email.complete', done.error);
          continue;
        }
        if (outcome === 'sent') counts.sent += 1;
        else if (outcome === 'retry') counts.retried += 1;
        else if (outcome === 'failed') counts.failed += 1;
        else counts.skipped += 1;
      }

      console.log(JSON.stringify({ level: 'info', where: 'send-email', requestId, ...counts }));
      return counts;
    },
    { cors: false },
  ),
);

// END OF FILE
