// admin-staff-actions: staff management that needs the service-role key. Only for staff with the permission staff.manage
// who passed the second factor (checked by has_permission). The real rules (only an Owner touches Owners, nobody changes their own role
// or disables themselves, the last active Owner is protected) and the audit_log row live in the database functions
// admin_staff_add / admin_staff_set_role / admin_staff_set_active (migration 002800), so they run as one transaction.
// Disabling takes effect at once: has_permission() reads is_active on every call.
//
// Input (JSON): { action, ... }
//   { action: 'invite',   email, role_key, display_name? }   sends an invitation email, then adds them as staff
//   { action: 'add',      user_id, role_key, display_name? } adds an existing account as staff
//   { action: 'set_role', user_id, role_key }
//   { action: 'disable',  user_id }       { action: 'enable', user_id }
// Output: { result: { user_id, role_key, is_active, changed } }
// If an invitation is sent but adding fails, the invited account exists without any staff access (harmless); retry with 'add'.

import { handle, readJson } from '../_shared/http.ts';
import { requirePermission } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { getEnv } from '../_shared/env.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { parseEmail, parseText, parseUuid } from '../_shared/validate.ts';

const ROLE_KEYS = ['owner', 'product_manager', 'order_manager', 'support_agent', 'content_manager', 'analyst'];

function parseRole(value: unknown): string {
  if (typeof value !== 'string' || !ROLE_KEYS.includes(value)) throw new AppError('VALIDATION_FAILED', 'Please choose a valid role.', { field: 'role_key' });
  return value;
}

Deno.serve(
  handle(async ({ req }) => {
    const actor = await requirePermission(req, 'staff.manage');
    await enforceRateLimit('staff-actions', [actor.id], 30, 600);
    const body = await readJson(req);
    const db = adminClient();
    const displayName = parseText(body.display_name, 'display_name', { max: 100, optional: true });

    let rpc;
    switch (body.action) {
      case 'invite': {
        const email = parseEmail(body.email);
        const roleKey = parseRole(body.role_key);
        const siteUrl = getEnv('SITE_URL');
        const invited = await db.auth.admin.inviteUserByEmail(email, siteUrl ? { redirectTo: `${siteUrl.replace(/\/+$/, '')}/admin` } : undefined);
        if (invited.error || !invited.data?.user) {
          // Most likely the email already has an account: use 'add' with that account's user id.
          throw new AppError('VALIDATION_FAILED', 'We could not invite that email. If it already has an account, add that account instead.');
        }
        rpc = await db.rpc('admin_staff_add', { p_actor: actor.id, p_user_id: invited.data.user.id, p_role_key: roleKey, p_display_name: displayName });
        break;
      }
      case 'add':
        rpc = await db.rpc('admin_staff_add', {
          p_actor: actor.id,
          p_user_id: parseUuid(body.user_id, 'user_id'),
          p_role_key: parseRole(body.role_key),
          p_display_name: displayName,
        });
        break;
      case 'set_role':
        rpc = await db.rpc('admin_staff_set_role', { p_actor: actor.id, p_target: parseUuid(body.user_id, 'user_id'), p_role_key: parseRole(body.role_key) });
        break;
      case 'disable':
      case 'enable':
        rpc = await db.rpc('admin_staff_set_active', { p_actor: actor.id, p_target: parseUuid(body.user_id, 'user_id'), p_active: body.action === 'enable' });
        break;
      default:
        throw new AppError('VALIDATION_FAILED', 'Unknown action.', { field: 'action' });
    }
    if (rpc.error) throw fromDbError(rpc.error);
    return { result: rpc.data };
  }),
);

// END OF FILE
