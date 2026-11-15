// @path: tests/unit/customer-model.test.js
import { describe, it, expect } from 'vitest';
import {
  accountStatusLabel,
  cleanStatusFilter,
  cleanSortField,
  allowedNextStatuses,
  needsReason,
  validateStatusChange,
  validateNote,
  validateProfileEdit,
  canViewCustomers,
  canManageCustomers,
  customerDisplayName,
  customerAlerts,
  lifetimeValueWords,
  NOTE_MAX,
} from '../../src/admin/lib/customer-model.js';

describe('labels and cleaners', () => {
  it('labels known and unknown statuses', () => {
    expect(accountStatusLabel('active')).toBe('Active');
    expect(accountStatusLabel('nope')).toBe('Unknown');
  });
  it('keeps only known filters and sort fields', () => {
    expect(cleanStatusFilter('disabled')).toBe('disabled');
    expect(cleanStatusFilter('drop table')).toBe('');
    expect(cleanSortField('lifetime_value')).toBe('lifetime_value');
    expect(cleanSortField('password')).toBe('created_at');
  });
});

describe('status changes', () => {
  const active = { account_status: 'active' };
  it('lists allowed moves', () => {
    expect(allowedNextStatuses(active)).toEqual(['restricted', 'disabled']);
    expect(allowedNextStatuses({ account_status: 'x' })).toEqual([]);
    expect(allowedNextStatuses(null)).toEqual([]);
  });
  it('needs a reason only for restrict and disable', () => {
    expect(needsReason('disabled')).toBe(true);
    expect(needsReason('restricted')).toBe(true);
    expect(needsReason('active')).toBe(false);
  });
  it('refuses a disable without a reason', () => {
    const r = validateStatusChange(active, 'disabled', 'no');
    expect(r.ok).toBe(false);
  });
  it('accepts a disable with a reason and a re-activation without one', () => {
    expect(validateStatusChange(active, 'disabled', 'Repeated fake orders').ok).toBe(true);
    expect(validateStatusChange({ account_status: 'disabled' }, 'active', '').ok).toBe(true);
  });
  it('refuses a move to the same or an unknown status', () => {
    expect(validateStatusChange(active, 'active', '').ok).toBe(false);
    expect(validateStatusChange(active, 'refunded', 'long enough').ok).toBe(false);
  });
  it('refuses a reason that is too long', () => {
    expect(validateStatusChange(active, 'disabled', 'x'.repeat(501)).ok).toBe(false);
  });
});

describe('notes and profile edits', () => {
  it('checks notes', () => {
    expect(validateNote('   ').ok).toBe(false);
    expect(validateNote('x'.repeat(NOTE_MAX + 1)).ok).toBe(false);
    expect(validateNote('  Called, wants size M  ')).toEqual({
      ok: true,
      errors: [],
      value: 'Called, wants size M',
    });
  });
  it('checks name and phone', () => {
    expect(validateProfileEdit({ name: '', phone: '' }).ok).toBe(false);
    expect(validateProfileEdit({ name: 'Asha', phone: 'abc' }).ok).toBe(false);
    const good = validateProfileEdit({ name: ' Asha ', phone: '+91 98765-43210' });
    expect(good.ok).toBe(true);
    expect(good.value).toEqual({ name: 'Asha', phone: '+919876543210' });
    expect(validateProfileEdit({ name: 'Asha' }).ok).toBe(true);
  });
});

describe('permissions and words', () => {
  it('reads permissions', () => {
    expect(canViewCustomers(['customers.view'])).toBe(true);
    expect(canManageCustomers(['customers.view'])).toBe(false);
    expect(canManageCustomers(undefined)).toBe(false);
  });
  it('shows a name, then an email, then a fallback', () => {
    expect(customerDisplayName({ name: 'Asha' })).toBe('Asha');
    expect(customerDisplayName({ name: ' ', email: 'a@b.in' })).toBe('a@b.in');
    expect(customerDisplayName({})).toBe('Unnamed customer');
  });
  it('lists alerts', () => {
    expect(customerAlerts({ account_status: 'disabled', has_open_return: true })).toEqual([
      'Account is disabled',
      'Has an open return',
    ]);
    expect(customerAlerts(null)).toEqual([]);
  });
  it('writes lifetime value', () => {
    expect(lifetimeValueWords(0)).toBe('Rs 0');
    expect(lifetimeValueWords(null)).toBe('Rs 0');
    expect(lifetimeValueWords(234800)).toBe('Rs 2,348');
  });
});
// END OF FILE
