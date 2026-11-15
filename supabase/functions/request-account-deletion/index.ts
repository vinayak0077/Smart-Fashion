// request-account-deletion: a signed-in customer asks for their account to be deleted (D34).
// This only RECORDS the request (status 'requested'). Nothing is deleted here; an admin processes it later (Phase 8).
// One open request per person (unique index account_deletion_requests_one_open_idx): asking again returns the same request (created = false).
//
// Input (JSON): { reason?: text <= 1000 }
// Output: { result: { request_id, status, requested_at, created } }
// Errors: AUTH_REQUIRED, VALIDATION_FAILED, RATE_LIMITED, SERVER_ERROR.

import { handle, readJson } from '../_shared/http.ts';
import { requireUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { asObject, parseText } from '../_shared/validate.ts';

async function findOpen(userId: string) {
  const { data, error } = await adminClient()
    .from('account_deletion_requests')
    .select('id, status, requested_at')
    .eq('user_id', userId)
    .in('status', ['requested', 'processing'])
    .maybeSingle();
  if (error) throw fromDbError(error);
  return data as { id: string; status: string; requested_at: string } | null;
}

Deno.serve(
  handle(async ({ req }) => {
    const user = await requireUser(req);
    await enforceRateLimit('account-deletion', [user.id], 5, 3600);

    const body = asObject(await readJson(req));
    const reason = parseText(body.reason, 'reason', { max: 1000, optional: true });

    const existing = await findOpen(user.id);
    if (existing) {
      return { result: { request_id: existing.id, status: existing.status, requested_at: existing.requested_at, created: false } };
    }

    const { data, error } = await adminClient()
      .from('account_deletion_requests')
      .insert({ user_id: user.id, reason, status: 'requested' })
      .select('id, status, requested_at')
      .single();

    if (error) {
      // A parallel click won the race (unique index): return the request that exists.
      if ((error as { code?: string }).code === '23505') {
        const again = await findOpen(user.id);
        if (again) return { result: { request_id: again.id, status: again.status, requested_at: again.requested_at, created: false } };
      }
      throw fromDbError(error);
    }
    if (!data) throw new AppError('SERVER_ERROR');
    return { result: { request_id: data.id, status: data.status, requested_at: data.requested_at, created: true } };
  }),
);

// END OF FILE
