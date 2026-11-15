// @path: src/services/admin-notification-service.js
/**
 * adminNotificationService (PLAN_P7 042): the notifications bell in the admin top bar.
 *   list({ limit? })        -> { items, total }   not-dismissed notifications, newest first
 *   unreadCount()           -> number
 *   markRead(ids)           -> void
 *   markAllRead()           -> void
 *   dismiss(id)             -> void               sets resolved_at (the row is kept)
 * The database decides which rows a person sees; this service only checks the arguments and shapes the rows.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { isUuid, shapeNotificationList } from '../admin/lib/notification-model.js';

const MAX_LIMIT = 50;

export const adminNotificationService = {
  async list({ limit = 15 } = {}) {
    const n = Math.min(Math.max(Number.parseInt(limit, 10) || 15, 1), MAX_LIMIT);
    const { rows, total } = await getRepos().auth.listAdminNotifications({ limit: n, offset: 0 });
    return { items: shapeNotificationList(rows), total };
  },

  async unreadCount() {
    return getRepos().auth.countUnreadAdminNotifications();
  },

  async markRead(ids) {
    const list = (Array.isArray(ids) ? ids : []).filter(isUuid);
    if (list.length === 0) throw new AppError('VALIDATION_FAILED', 'Choose a notification first.', { field: 'ids' });
    await getRepos().auth.markAdminNotificationsRead(list);
  },

  async markAllRead() {
    await getRepos().auth.markAllAdminNotificationsRead();
  },

  async dismiss(id) {
    if (!isUuid(id)) throw new AppError('VALIDATION_FAILED', 'Choose a notification first.', { field: 'id' });
    await getRepos().auth.resolveAdminNotification(id);
  },
};

// END OF FILE
