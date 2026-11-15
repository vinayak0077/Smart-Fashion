// @path: src/adapters/backend/supabase/admin-notifications.js
/**
 * Admin notifications (PLAN_P7 041). Reads and updates the `notifications` table directly: row access is decided by the
 * database (a staff member sees a row only when they hold its required_permission, at aal2; the browser may only
 * change is_read, read_by, read_at, resolved_at: migration 20261031001600). Merged into the `auth` repository in
 * ./index.js, like the dashboard reads (DECISIONS_LOG P7-10).
 */
import { AppError } from '../../../core/errors.js';
import { NOTIFICATION_COLUMNS } from '../../../admin/lib/notification-model.js';
import { getClient } from './client.js';
import { unwrap } from './errors.js';

async function currentUserId() {
  const { data } = await getClient().auth.getSession();
  const id = data?.session?.user?.id;
  if (!id) throw new AppError('AUTH_REQUIRED');
  return id;
}

export function createAdminNotificationsRepository() {
  return {
    /** @param {{ limit?: number, offset?: number }} [args] @returns {Promise<{ rows: object[], total: number }>} not-dismissed rows, newest first */
    async listAdminNotifications({ limit = 15, offset = 0 } = {}) {
      const result = await getClient()
        .from('notifications')
        .select(NOTIFICATION_COLUMNS, { count: 'exact' })
        .is('resolved_at', null)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);
      const rows = unwrap(result);
      return { rows: rows ?? [], total: Number.isFinite(result.count) ? result.count : (rows ?? []).length };
    },

    /** @returns {Promise<number>} how many not-dismissed notifications are unread */
    async countUnreadAdminNotifications() {
      const result = await getClient().from('notifications').select('id', { count: 'exact', head: true }).eq('is_read', false).is('resolved_at', null);
      unwrap(result);
      return Number.isFinite(result.count) ? result.count : 0;
    },

    /** @param {string[]} ids */
    async markAdminNotificationsRead(ids) {
      const userId = await currentUserId();
      unwrap(await getClient().from('notifications').update({ is_read: true, read_by: userId, read_at: new Date().toISOString() }).in('id', ids).eq('is_read', false));
    },

    async markAllAdminNotificationsRead() {
      const userId = await currentUserId();
      unwrap(await getClient().from('notifications').update({ is_read: true, read_by: userId, read_at: new Date().toISOString() }).eq('is_read', false).is('resolved_at', null));
    },

    /** "Dismiss": the row stays in the database with resolved_at set. @param {string} id */
    async resolveAdminNotification(id) {
      const userId = await currentUserId();
      const now = new Date().toISOString();
      unwrap(await getClient().from('notifications').update({ resolved_at: now, is_read: true, read_by: userId, read_at: now }).eq('id', id));
    },
  };
}

// END OF FILE
