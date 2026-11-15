// @path: src/admin/lib/support-model.js
// Pure helpers for the admin Support inbox (no network, no DOM).
// Words match the database (migration 20261031000900): status open | pending_staff | pending_customer | resolved | closed,
// priority low | normal | high, category general | order | payment | shipping | return | product | account | other.
// Validators return { ok, errors: string[], value? } (same style as customer-model.js); adminSupportService turns them into { field: message }.

export const SUPPORT_STATUS_LABELS = Object.freeze({
  open: 'Open',
  pending_staff: 'Waiting for staff',
  pending_customer: 'Waiting for customer',
  resolved: 'Resolved',
  closed: 'Closed',
});

export const SUPPORT_PRIORITY_LABELS = Object.freeze({ low: 'Low', normal: 'Normal', high: 'High' });

export const SUPPORT_CATEGORY_LABELS = Object.freeze({
  general: 'General',
  order: 'Order inquiry',
  payment: 'Payment issue',
  shipping: 'Shipping or delivery',
  return: 'Return or refund',
  product: 'Product question',
  account: 'Account problem',
  other: 'Other',
});

// Filter keys for the "Show" box on the list page ('' means all).
export const SUPPORT_STATUS_FILTERS = Object.freeze([
  'unresolved',
  'open',
  'pending_staff',
  'pending_customer',
  'resolved',
  'closed',
  'unassigned',
  'mine',
]);

export const SUPPORT_FILTER_LABELS = Object.freeze({
  unresolved: 'Needs work (not resolved or closed)',
  open: 'Open',
  pending_staff: 'Waiting for staff',
  pending_customer: 'Waiting for customer',
  resolved: 'Resolved',
  closed: 'Closed',
  unassigned: 'Not assigned',
  mine: 'Assigned to me',
});

export const SUPPORT_CATEGORIES = Object.freeze(Object.keys(SUPPORT_CATEGORY_LABELS));
export const SUPPORT_PRIORITIES = Object.freeze(Object.keys(SUPPORT_PRIORITY_LABELS));
export const SUPPORT_SORT_FIELDS = Object.freeze(['last_message_at', 'created_at', 'ticket_number', 'name', 'status', 'priority', 'category']);

export const NOTE_MIN = 1;
export const NOTE_MAX = 2000;
export const REPLY_MIN = 2;
export const REPLY_MAX = 5000;

// Staff may move a request between these states. Moving a request to "waiting for customer" also happens by itself when staff reply.
export const STATUS_MOVES = Object.freeze({
  open: ['pending_customer', 'resolved', 'closed'],
  pending_staff: ['pending_customer', 'resolved', 'closed'],
  pending_customer: ['pending_staff', 'resolved', 'closed'],
  resolved: ['open', 'closed'],
  closed: ['open'],
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function supportStatusLabel(status) {
  return SUPPORT_STATUS_LABELS[status] || 'Unknown';
}

export function priorityLabel(priority) {
  return SUPPORT_PRIORITY_LABELS[priority] || 'Unknown';
}

export function categoryLabel(category) {
  return SUPPORT_CATEGORY_LABELS[category] || 'Other';
}

export function cleanStatusFilter(value) {
  return SUPPORT_STATUS_FILTERS.includes(value) ? value : '';
}

export function cleanCategoryFilter(value) {
  return SUPPORT_CATEGORIES.includes(value) ? value : '';
}

export function cleanSortField(value) {
  return SUPPORT_SORT_FIELDS.includes(value) ? value : 'last_message_at';
}

export function allowedNextStatuses(request) {
  const from = request && request.status;
  return STATUS_MOVES[from] ? [...STATUS_MOVES[from]] : [];
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function validateStatusChange(request, to) {
  const errors = [];
  if (!allowedNextStatuses(request).includes(to)) errors.push('This request cannot be moved to that status.');
  return { ok: errors.length === 0, errors };
}

export function validatePriority(request, to) {
  const errors = [];
  if (!SUPPORT_PRIORITIES.includes(to)) errors.push('Choose a priority: low, normal or high.');
  else if (request && request.priority === to) errors.push('The priority is already set to that.');
  return { ok: errors.length === 0, errors };
}

// assigneeId '' or null means "not assigned".
export function validateAssignee(assigneeId) {
  const value = assigneeId === null || assigneeId === undefined ? '' : String(assigneeId).trim();
  if (value !== '' && !UUID.test(value)) return { ok: false, errors: ['Choose a staff member from the list.'], value: null };
  return { ok: true, errors: [], value: value === '' ? null : value };
}

export function validateNote(text) {
  const value = cleanText(text);
  const errors = [];
  if (value.length < NOTE_MIN) errors.push('Write a note first.');
  else if (value.length > NOTE_MAX) errors.push(`A note can be at most ${NOTE_MAX} characters.`);
  return { ok: errors.length === 0, errors, value };
}

export function validateReply(text) {
  const value = cleanText(text);
  const errors = [];
  if (value.length < REPLY_MIN) errors.push(`Write a reply of at least ${REPLY_MIN} characters.`);
  else if (value.length > REPLY_MAX) errors.push(`A reply can be at most ${REPLY_MAX} characters.`);
  return { ok: errors.length === 0, errors, value };
}

export function canViewSupport(permissions) {
  return Array.isArray(permissions) && permissions.includes('support.view');
}

export function canManageSupport(permissions) {
  return Array.isArray(permissions) && permissions.includes('support.manage');
}

// Words for the list: the person's name, or the email when no name was given.
export function requestDisplayName(row) {
  const name = cleanText(row && row.name);
  if (name) return name;
  return cleanText(row && row.email) || 'Unknown sender';
}

// Whole days since an ISO time (never negative). Returns null when the time is not valid.
export function ageDays(iso, now = new Date()) {
  const t = iso ? new Date(iso).getTime() : NaN;
  const n = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(t) || !Number.isFinite(n)) return null;
  return Math.max(Math.floor((n - t) / 86400000), 0);
}

// Small warnings shown beside a request on the list and details pages.
export function requestAlerts(row, now = new Date()) {
  const alerts = [];
  if (!row) return alerts;
  const open = row.status !== 'resolved' && row.status !== 'closed';
  if (open && !row.assigned_to) alerts.push('Not assigned');
  if (open && row.priority === 'high') alerts.push('High priority');
  if (row.status === 'pending_staff') {
    const days = ageDays(row.last_message_at, now);
    if (days !== null && days >= 2) alerts.push(`Customer waiting ${days} days`);
  }
  if (row.is_guest) alerts.push('Guest (no account)');
  return alerts;
}

// What the person sees about the email of one staff reply. The database works this out from the email queue; we only name it.
export function emailStatusLabel(status) {
  switch (status) {
    case 'sent':
      return 'Emailed to the customer';
    case 'queued':
      return 'Email queued, not sent yet';
    case 'failed':
      return 'Email failed';
    case 'not_sent':
      return 'Not emailed (email is not set up)';
    default:
      return '';
  }
}

export function authorLabel(type) {
  if (type === 'customer') return 'Customer';
  if (type === 'staff') return 'Staff';
  if (type === 'system') return 'System';
  return 'Unknown';
}
// END OF FILE
