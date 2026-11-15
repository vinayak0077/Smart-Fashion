// @path: supabase/functions/admin-customer-actions/index.ts
// admin-customer-actions: customer account status changes that need the service-role key. Only for staff with the permission
// customers.manage who passed the second factor (checked by has_permission inside requirePermission).
// The rules (reason needed, no self-change, staff accounts refused, history row, audit row) live in the database function
// admin_customer_set_status_for (migration 20261111000700), which runs as one transaction. This function then blocks or unblocks the
// LOGIN: disabled = the sign-in is banned (about 100 years); active or restricted = the ban is lifted.
// If blocking the login fails, the status change is undone and the caller gets an error, so the flag and the login never disagree.
// "restricted" is a flag only for now (it does not stop sign-in or ordering; see DECISIONS_LOG P8F).
// A person who is already signed in keeps their session until it expires (Supabase default: up to one hour).
//
// Input (JSON): { action: 'set_status', customer_id, to_status: 'active' | 'restricted' | 'disabled', reason? }
// Output: { result: { customer_id, from_status, to_status, changed } }

import { handle, readJson } from '../_shared/http.ts';
import { requirePermission } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { parseText, parseUuid } from '../_shared/validate.ts';

const STATUSES = ['active', 'restricted', 'disabled'];
const BAN_FOREVER = '876000h'; // about 100 years
const UNDO_REASON = 'Automatic undo: the login block failed';

Deno.serve(
  handle(async ({ req }) => {
    const actor = await requirePermission(req, 'customers.manage');
    await enforceRateLimit('customer-actions', [actor.id], 30, 600);
    const body = await readJson(req);
    if (body.action !== 'set_status') throw new AppError('VALIDATION_FAILED', 'Unknown action.', { field: 'action' });

    const customerId = parseUuid(body.customer_id, 'customer_id');
    const toStatus = body.to_status;
    if (typeof toStatus !== 'string' || !STATUSES.includes(toStatus)) {
      throw new AppError('VALIDATION_FAILED', 'Please choose a valid status.', { field: 'to_status' });
    }
    const reason = parseText(body.reason, 'reason', { max: 500, optional: true });

    const db = adminClient();
    const rpc = await db.rpc('admin_customer_set_status_for', {
      p_actor: actor.id,
      p_customer: customerId,
      p_to: toStatus,
      p_reason: reason,
    });
    if (rpc.error) throw fromDbError(rpc.error);
    const result = rpc.data as { from_status: string; to_status: string; changed: boolean };

    // Block (disabled) or unblock (anything else). Done even when nothing changed, so a half-finished earlier call is repaired.
    const banned = await db.auth.admin.updateUserById(customerId, { ban_duration: toStatus === 'disabled' ? BAN_FOREVER : 'none' });
    if (banned.error) {
      if (result.changed) {
        // Put the old status back so the flag matches the real login state.
        await db.rpc('admin_customer_set_status_for', {
          p_actor: actor.id,
          p_customer: customerId,
          p_to: result.from_status,
          p_reason: UNDO_REASON,
        });
      }
      throw new AppError('VALIDATION_FAILED', 'The login could not be changed, so the status was not changed. Please try again.');
    }
    return { result };
  }),
);

// END OF FILE
