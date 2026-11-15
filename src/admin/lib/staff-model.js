// @path: src/admin/lib/staff-model.js
/**
 * staff-model.js (PLAN_P7 051): pure helpers for the Owner-only staff page. No DOM, no network.
 * The real rules (only an Owner touches Owners, nobody changes their own role or disables themselves, the last
 * active Owner is protected) run in the database functions behind the admin-staff-actions Edge Function.
 * canActOnStaff() only decides which buttons to SHOW; the server decides what is allowed.
 */
import { isUuid } from './notification-model.js';

/** The six fixed roles (migration 20261031000200). */
export const ROLES = [
  { value: 'owner', label: 'Owner' },
  { value: 'product_manager', label: 'Product Manager' },
  { value: 'order_manager', label: 'Order Manager' },
  { value: 'support_agent', label: 'Support Agent' },
  { value: 'content_manager', label: 'Content Manager' },
  { value: 'analyst', label: 'Analyst' },
];

export const STAFF_COLUMNS = 'user_id, display_name, is_active, disabled_at, created_at, roles!inner(key, name)';
export const STAFF_SORT_FIELDS = ['display_name', 'created_at', 'is_active'];

const ROLE_KEYS = ROLES.map((r) => r.value);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isRoleKey(value) {
  return typeof value === 'string' && ROLE_KEYS.includes(value);
}

export function roleLabel(key) {
  return ROLES.find((r) => r.value === key)?.label || 'Unknown role';
}

/** @param {object} row a staff_members row with the embedded role */
export function shapeStaffRow(row) {
  const role = Array.isArray(row.roles) ? row.roles[0] : row.roles;
  const roleKey = role?.key || '';
  const name = row.display_name && String(row.display_name).trim() ? String(row.display_name).trim() : `Staff ${String(row.user_id).slice(0, 8)}`;
  return {
    userId: String(row.user_id),
    displayName: row.display_name || '',
    name,
    roleKey,
    roleName: role?.name || roleLabel(roleKey),
    isActive: Boolean(row.is_active),
    disabledAt: row.disabled_at || null,
    createdAt: row.created_at || null,
  };
}

function cleanName(value) {
  return String(value ?? '').trim();
}

function nameProblem(name) {
  return name.length > 100 ? 'The name can be at most 100 characters.' : null;
}

/** @returns {{ ok: boolean, errors: Record<string,string>, value: { email: string, role_key: string, display_name?: string } }} */
export function validateInvite({ email, role_key: roleKey, display_name: displayName } = {}) {
  const errors = {};
  const cleanEmail = String(email ?? '').trim().toLowerCase();
  if (!cleanEmail) errors.email = 'Enter the email address to invite.';
  else if (cleanEmail.length > 254 || !EMAIL.test(cleanEmail)) errors.email = 'Enter a valid email address.';
  if (!isRoleKey(roleKey)) errors.role_key = 'Choose a role.';
  const name = cleanName(displayName);
  const nameError = nameProblem(name);
  if (nameError) errors.display_name = nameError;
  const value = { email: cleanEmail, role_key: roleKey };
  if (name) value.display_name = name;
  return { ok: Object.keys(errors).length === 0, errors, value };
}

/** @returns {{ ok: boolean, errors: Record<string,string>, value: { user_id: string, role_key: string, display_name?: string } }} */
export function validateAdd({ user_id: userId, role_key: roleKey, display_name: displayName } = {}) {
  const errors = {};
  const id = String(userId ?? '').trim();
  if (!isUuid(id)) errors.user_id = 'Enter the account id (a long code like 123e4567-e89b-12d3-a456-426614174000).';
  if (!isRoleKey(roleKey)) errors.role_key = 'Choose a role.';
  const name = cleanName(displayName);
  const nameError = nameProblem(name);
  if (nameError) errors.display_name = nameError;
  const value = { user_id: id, role_key: roleKey };
  if (name) value.display_name = name;
  return { ok: Object.keys(errors).length === 0, errors, value };
}

/** The first error message, for one line of text. */
export function firstError(errors) {
  const first = Object.values(errors || {})[0];
  return first || '';
}

/**
 * Which buttons to show for one staff row (display only).
 * @param {{ selfId: string|null, selfRoleKey: string|null }} me
 * @param {{ userId: string, roleKey: string }} row
 * @returns {{ canChangeRole: boolean, canToggle: boolean, note: string }}
 */
export function canActOnStaff(me, row) {
  if (me?.selfId && row.userId === me.selfId) return { canChangeRole: false, canToggle: false, note: 'This is your own account.' };
  if (row.roleKey === 'owner' && me?.selfRoleKey !== 'owner') return { canChangeRole: false, canToggle: false, note: 'Only an Owner can change an Owner.' };
  return { canChangeRole: true, canToggle: true, note: '' };
}

// END OF FILE
