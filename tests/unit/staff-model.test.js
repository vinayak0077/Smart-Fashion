// @path: tests/unit/staff-model.test.js
import { describe, expect, it } from 'vitest';
import { ROLES, canActOnStaff, firstError, isRoleKey, roleLabel, shapeStaffRow, validateAdd, validateInvite } from '../../src/admin/lib/staff-model.js';

const ID = '123e4567-e89b-12d3-a456-426614174000';
const OTHER = '223e4567-e89b-12d3-a456-426614174000';

describe('staff-model', () => {
  it('has the six fixed roles', () => {
    expect(ROLES).toHaveLength(6);
    expect(isRoleKey('owner')).toBe(true);
    expect(isRoleKey('admin')).toBe(false);
    expect(roleLabel('support_agent')).toBe('Support Agent');
    expect(roleLabel('x')).toBe('Unknown role');
  });

  it('shapes a row with an embedded role (object or list)', () => {
    const a = shapeStaffRow({ user_id: ID, display_name: ' Asha ', is_active: true, created_at: '2026-11-10T10:00:00Z', roles: { key: 'owner', name: 'Owner' } });
    expect(a.name).toBe('Asha');
    expect(a.roleKey).toBe('owner');
    expect(a.isActive).toBe(true);
    const b = shapeStaffRow({ user_id: ID, display_name: null, is_active: false, disabled_at: '2026-11-11T00:00:00Z', roles: [{ key: 'analyst', name: 'Analyst' }] });
    expect(b.name).toBe('Staff 123e4567');
    expect(b.roleName).toBe('Analyst');
    expect(b.isActive).toBe(false);
  });

  it('checks the invite form', () => {
    const ok = validateInvite({ email: '  Asha@Example.com ', role_key: 'analyst', display_name: ' Asha ' });
    expect(ok.ok).toBe(true);
    expect(ok.value).toEqual({ email: 'asha@example.com', role_key: 'analyst', display_name: 'Asha' });
    const noName = validateInvite({ email: 'a@b.co', role_key: 'owner' });
    expect(noName.ok).toBe(true);
    expect('display_name' in noName.value).toBe(false);
    const bad = validateInvite({ email: 'nope', role_key: 'boss', display_name: 'x'.repeat(101) });
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.errors)).toHaveLength(3);
    expect(firstError(bad.errors)).toBe('Enter a valid email address.');
    expect(validateInvite().ok).toBe(false);
  });

  it('checks the add form', () => {
    expect(validateAdd({ user_id: ID, role_key: 'analyst' }).ok).toBe(true);
    const bad = validateAdd({ user_id: 'abc', role_key: '' });
    expect(bad.ok).toBe(false);
    expect(bad.errors.user_id).toBeTruthy();
    expect(bad.errors.role_key).toBeTruthy();
    expect(firstError({})).toBe('');
  });

  it('decides which buttons to show', () => {
    const me = { selfId: ID, selfRoleKey: 'owner' };
    expect(canActOnStaff(me, { userId: ID, roleKey: 'owner' }).canToggle).toBe(false);
    expect(canActOnStaff(me, { userId: OTHER, roleKey: 'owner' }).canToggle).toBe(true);
    expect(canActOnStaff(me, { userId: OTHER, roleKey: 'analyst' }).canChangeRole).toBe(true);
    const notOwner = { selfId: ID, selfRoleKey: 'order_manager' };
    expect(canActOnStaff(notOwner, { userId: OTHER, roleKey: 'owner' }).note).toBe('Only an Owner can change an Owner.');
  });
});

// END OF FILE
