// @path: src/admin/lib/customer-model.js
// Pure helpers for the admin Customers module (no network, no DOM).
// ASSUMED, to check against the migrations in Batch 2: account status words
// active | restricted | disabled, and the list row fields used below.

export const ACCOUNT_STATUS_LABELS = Object.freeze({
  active: 'Active',
  restricted: 'Restricted',
  disabled: 'Disabled',
});

// Filter keys shown on the list page ('' means all).
export const CUSTOMER_STATUS_FILTERS = Object.freeze([
  'active',
  'restricted',
  'disabled',
  'deletion_requested',
  'new_30d',
  'has_orders',
  'no_orders',
]);

export const CUSTOMER_FILTER_LABELS = Object.freeze({
  active: 'Active',
  restricted: 'Restricted',
  disabled: 'Disabled',
  deletion_requested: 'Asked to delete account',
  new_30d: 'New in the last 30 days',
  has_orders: 'Has orders',
  no_orders: 'No orders yet',
});

export const CUSTOMER_SORT_FIELDS = Object.freeze([
  'created_at',
  'name',
  'email',
  'order_count',
  'lifetime_value',
  'last_order_at',
]);

export const REASON_MIN = 5;
export const REASON_MAX = 500;
export const NOTE_MAX = 1000;
export const NAME_MAX = 100;

// Staff may move an account between these states. Moving to a worse state needs a reason.
export const STATUS_MOVES = Object.freeze({
  active: ['restricted', 'disabled'],
  restricted: ['active', 'disabled'],
  disabled: ['active', 'restricted'],
});

export function accountStatusLabel(status) {
  return ACCOUNT_STATUS_LABELS[status] || 'Unknown';
}

export function cleanStatusFilter(value) {
  return CUSTOMER_STATUS_FILTERS.includes(value) ? value : '';
}

export function cleanSortField(value) {
  return CUSTOMER_SORT_FIELDS.includes(value) ? value : 'created_at';
}

export function allowedNextStatuses(customer) {
  const from = customer && customer.account_status;
  return STATUS_MOVES[from] ? [...STATUS_MOVES[from]] : [];
}

// Restricting or disabling needs a written reason; re-activating does not.
export function needsReason(to) {
  return to === 'restricted' || to === 'disabled';
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function validateStatusChange(customer, to, reason) {
  const errors = [];
  if (!allowedNextStatuses(customer).includes(to)) {
    errors.push('This account cannot be moved to that status.');
  }
  if (needsReason(to)) {
    const text = cleanText(reason);
    if (text.length < REASON_MIN) {
      errors.push(`Write a reason of at least ${REASON_MIN} characters.`);
    } else if (text.length > REASON_MAX) {
      errors.push(`The reason can be at most ${REASON_MAX} characters.`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export function validateNote(text) {
  const value = cleanText(text);
  const errors = [];
  if (!value) errors.push('Write a note first.');
  else if (value.length > NOTE_MAX) errors.push(`A note can be at most ${NOTE_MAX} characters.`);
  return { ok: errors.length === 0, errors, value };
}

// Staff may change only the display name and the phone number. Never the email.
export function validateProfileEdit({ name, phone } = {}) {
  const errors = [];
  const cleanName = cleanText(name);
  const cleanPhone = cleanText(phone).replace(/[\s-]/g, '');
  if (!cleanName) errors.push('Name is required.');
  else if (cleanName.length > NAME_MAX) errors.push(`Name can be at most ${NAME_MAX} characters.`);
  if (cleanPhone && !/^\+?[0-9]{7,15}$/.test(cleanPhone)) {
    errors.push('Phone must be 7 to 15 digits, with an optional + at the start.');
  }
  return { ok: errors.length === 0, errors, value: { name: cleanName, phone: cleanPhone } };
}

export function canViewCustomers(permissions) {
  return Array.isArray(permissions) && permissions.includes('customers.view');
}

export function canManageCustomers(permissions) {
  return Array.isArray(permissions) && permissions.includes('customers.manage');
}

// Words for the list: shows the name, or the email when no name was given.
export function customerDisplayName(row) {
  const name = cleanText(row && row.name);
  if (name) return name;
  const email = cleanText(row && (row.email || row.contact_email));
  return email || 'Unnamed customer';
}

// Small warnings shown beside a customer on the list and details pages.
export function customerAlerts(row) {
  const alerts = [];
  if (!row) return alerts;
  if (row.account_status === 'disabled') alerts.push('Account is disabled');
  if (row.account_status === 'restricted') alerts.push('Account is restricted');
  if (row.deletion_requested) alerts.push('Asked to delete the account');
  if (row.has_open_return) alerts.push('Has an open return');
  if (row.has_open_ticket) alerts.push('Has an open support request');
  return alerts;
}

// Lifetime value is worked out by the database from eligible orders (paid or
// delivered, minus refunds). This only turns the stored minor units into words.
export function lifetimeValueWords(minor) {
  const n = Number(minor);
  if (!Number.isFinite(n) || n <= 0) return 'Rs 0';
  const rupees = Math.round(n) / 100;
  return 'Rs ' + rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}
// END OF FILE
