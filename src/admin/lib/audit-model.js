// @path: src/admin/lib/audit-model.js
/**
 * audit-model.js (PLAN_P7 045): pure helpers for the activity log (the `audit_log` table, read-only).
 * No DOM, no network. audit_log.summary is { before: {...}, after: {...} } with only changed, safe fields (CONTRACTS);
 * this file still masks anything that looks like a secret before it is shown.
 */
export const AUDIT_COLUMNS = 'id, occurred_at, actor_id, actor_role, action, entity_type, entity_id, summary, is_demo';
/** Columns the table may be sorted by (checked again in the service). */
export const AUDIT_SORT_FIELDS = ['occurred_at', 'action', 'entity_type'];

const SECRET_KEY = /(token|secret|password|passwd|hash|otp|api_?key)/i;
const MAX_VALUE_LENGTH = 120;

/** Removes characters that could change the meaning of a search filter. Max 80 characters. */
export function sanitizeSearch(text) {
  return String(text ?? '')
    .replace(/[,()%*\\"'`;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

/** Keeps only letters, digits, dot, dash and underscore (for table names and action names). Max 60 characters. */
export function sanitizeToken(text) {
  return String(text ?? '')
    .replace(/[^a-zA-Z0-9_.-]/g, '')
    .slice(0, 60);
}

/** First 8 characters of an id, for display. */
export function shortId(id) {
  return id ? String(id).slice(0, 8) : '';
}

/** "order.status_changed" -> "Order status changed". */
export function actionLabel(action) {
  const text = String(action ?? '').replace(/[._]+/g, ' ').trim().toLowerCase();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

/** "order_items" -> "order items". */
export function entityLabel(type) {
  return String(type ?? '').replace(/[._]+/g, ' ').trim();
}

function formatValue(key, value) {
  if (SECRET_KEY.test(key)) return '[hidden]';
  if (value === null || value === undefined) return '\u2014';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}\u2026` : text;
}

/**
 * @param {unknown} summary audit_log.summary
 * @returns {Array<{ field: string, before: string, after: string }>}
 */
export function summarizeChanges(summary) {
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) return [];
  const hasShape = 'before' in summary || 'after' in summary;
  const before = hasShape && summary.before && typeof summary.before === 'object' ? summary.before : {};
  const after = hasShape ? (summary.after && typeof summary.after === 'object' ? summary.after : {}) : summary;
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return fields.map((field) => ({ field, before: formatValue(field, before[field]), after: formatValue(field, after[field]) }));
}

/** @param {object} row an audit_log row */
export function shapeAuditRow(row) {
  return {
    id: row.id,
    occurredAt: row.occurred_at || null,
    actorRole: row.actor_role || (row.actor_id ? 'staff' : 'system'),
    actorId: row.actor_id || null,
    actorShort: shortId(row.actor_id),
    action: row.action || '',
    actionLabel: actionLabel(row.action),
    entityType: row.entity_type || '',
    entityLabel: entityLabel(row.entity_type),
    entityId: row.entity_id || null,
    entityShort: shortId(row.entity_id),
    changes: summarizeChanges(row.summary),
    isDemo: Boolean(row.is_demo),
  };
}

function isRealDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

/** Start of a day in India (UTC+05:30) as a timestamp text, or null for a bad day. */
export function dayStartIso(day) {
  return isRealDay(day) ? `${day}T00:00:00+05:30` : null;
}

/** Start of the NEXT day in India: use it as an exclusive upper bound for "to this day". */
export function nextDayStartIso(day) {
  if (!isRealDay(day)) return null;
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return `${d.toISOString().slice(0, 10)}T00:00:00+05:30`;
}

// END OF FILE
