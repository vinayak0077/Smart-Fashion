// @path: src/admin/lib/notification-model.js
/**
 * notification-model.js (PLAN_P7 039): pure helpers for the admin notifications bell. No DOM, no network.
 * Shapes the rows of the `notifications` table (migration 20261031000900) for the page.
 */
export const NOTIFICATION_COLUMNS =
  'id, type, title, body, severity, required_permission, order_id, entity_type, entity_id, is_read, read_at, resolved_at, is_demo, created_at';

export const SEVERITY_LABELS = { info: 'Info', warning: 'Warning', critical: 'Critical' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @returns {boolean} true for a UUID text */
export function isUuid(value) {
  return typeof value === 'string' && UUID.test(value);
}

/** @returns {'info'|'warning'|'critical'} anything unknown becomes 'info' */
export function normalizeSeverity(value) {
  return value === 'warning' || value === 'critical' ? value : 'info';
}

export function severityLabel(value) {
  return SEVERITY_LABELS[normalizeSeverity(value)];
}

/**
 * Where a notification points (the Phase 8 admin pages). Returns null when there is nothing safe to link to.
 * @param {{ order_id?: string|null, entity_type?: string|null, entity_id?: string|null }} row
 */
export function notificationHref(row) {
  if (row?.order_id && isUuid(row.order_id)) return `/admin/order-details.html?id=${encodeURIComponent(row.order_id)}`;
  const id = row?.entity_id;
  if (!id || !isUuid(id)) return null;
  switch (row.entity_type) {
    case 'order':
      return `/admin/order-details.html?id=${encodeURIComponent(id)}`;
    case 'support_request':
      return `/admin/request-details.html?id=${encodeURIComponent(id)}`;
    case 'product':
      return `/admin/product-edit.html?id=${encodeURIComponent(id)}`;
    default:
      return null;
  }
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", or a date after a week. */
export function timeAgo(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const seconds = Math.max(0, Math.round((now - t) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return '1 day ago';
  if (days < 8) return `${days} days ago`;
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

/** Text for the small number on the bell: '' for zero, '99+' above 99. */
export function badgeText(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return '';
  return n > 99 ? '99+' : String(Math.floor(n));
}

/** @param {object} row a notifications row */
export function shapeNotification(row) {
  return {
    id: String(row.id),
    type: row.type || '',
    title: String(row.title ?? ''),
    body: row.body ? String(row.body) : '',
    severity: normalizeSeverity(row.severity),
    severityLabel: severityLabel(row.severity),
    isRead: Boolean(row.is_read),
    isResolved: Boolean(row.resolved_at),
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at || null,
    href: notificationHref(row),
  };
}

/** Keeps the server order (newest first) and shapes every row. */
export function shapeNotificationList(rows) {
  return (Array.isArray(rows) ? rows : []).map(shapeNotification);
}

// END OF FILE
