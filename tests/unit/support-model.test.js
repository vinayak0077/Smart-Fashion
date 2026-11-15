// @path: tests/unit/support-model.test.js
import { describe, expect, it } from 'vitest';
import {
  ageDays,
  allowedNextStatuses,
  authorLabel,
  cleanSortField,
  cleanStatusFilter,
  emailStatusLabel,
  requestAlerts,
  requestDisplayName,
  supportStatusLabel,
  validateAssignee,
  validateNote,
  validatePriority,
  validateReply,
  validateStatusChange,
  canManageSupport,
  canViewSupport,
} from '../../src/admin/lib/support-model.js';

const NOW = new Date('2026-11-11T12:00:00Z');

describe('support-model words and cleaners', () => {
  it('names statuses and falls back safely', () => {
    expect(supportStatusLabel('pending_staff')).toBe('Waiting for staff');
    expect(supportStatusLabel('nope')).toBe('Unknown');
  });
  it('cleans the filter and sort field', () => {
    expect(cleanStatusFilter('unassigned')).toBe('unassigned');
    expect(cleanStatusFilter('x')).toBe('');
    expect(cleanSortField('priority')).toBe('priority');
    expect(cleanSortField('drop table')).toBe('last_message_at');
  });
  it('shows a name or the email', () => {
    expect(requestDisplayName({ name: ' Asha ', email: 'a@b.c' })).toBe('Asha');
    expect(requestDisplayName({ name: '', email: 'a@b.c' })).toBe('a@b.c');
    expect(requestDisplayName(null)).toBe('Unknown sender');
  });
  it('names email states and authors', () => {
    expect(emailStatusLabel('sent')).toBe('Emailed to the customer');
    expect(emailStatusLabel('not_applicable')).toBe('');
    expect(authorLabel('staff')).toBe('Staff');
  });
});

describe('support-model changes', () => {
  it('lists the allowed status moves', () => {
    expect(allowedNextStatuses({ status: 'closed' })).toEqual(['open']);
    expect(allowedNextStatuses({ status: 'open' })).toContain('resolved');
    expect(allowedNextStatuses({ status: 'zzz' })).toEqual([]);
  });
  it('checks a status change', () => {
    expect(validateStatusChange({ status: 'open' }, 'closed').ok).toBe(true);
    expect(validateStatusChange({ status: 'closed' }, 'resolved').ok).toBe(false);
  });
  it('checks a priority change', () => {
    expect(validatePriority({ priority: 'normal' }, 'high').ok).toBe(true);
    expect(validatePriority({ priority: 'high' }, 'high').ok).toBe(false);
    expect(validatePriority({ priority: 'high' }, 'urgent').ok).toBe(false);
  });
  it('checks an assignee', () => {
    expect(validateAssignee('').value).toBe(null);
    expect(validateAssignee(null).ok).toBe(true);
    expect(validateAssignee('123e4567-e89b-42d3-a456-426614174000').ok).toBe(true);
    expect(validateAssignee('bob').ok).toBe(false);
  });
  it('checks notes and replies', () => {
    expect(validateNote('   ').ok).toBe(false);
    expect(validateNote(' ok ').value).toBe('ok');
    expect(validateNote('x'.repeat(2001)).ok).toBe(false);
    expect(validateReply('a').ok).toBe(false);
    expect(validateReply('Thanks, done.').ok).toBe(true);
    expect(validateReply('x'.repeat(5001)).ok).toBe(false);
  });
  it('checks permissions', () => {
    expect(canViewSupport(['support.view'])).toBe(true);
    expect(canManageSupport(['support.view'])).toBe(false);
    expect(canManageSupport(undefined)).toBe(false);
  });
});

describe('support-model alerts', () => {
  it('counts whole days', () => {
    expect(ageDays('2026-11-09T11:00:00Z', NOW)).toBe(2);
    expect(ageDays('bad', NOW)).toBe(null);
    expect(ageDays('2026-11-12T00:00:00Z', NOW)).toBe(0);
  });
  it('warns about open, high and waiting requests', () => {
    const alerts = requestAlerts({ status: 'pending_staff', priority: 'high', assigned_to: null, last_message_at: '2026-11-08T12:00:00Z', is_guest: true }, NOW);
    expect(alerts).toContain('Not assigned');
    expect(alerts).toContain('High priority');
    expect(alerts).toContain('Customer waiting 3 days');
    expect(alerts).toContain('Guest (no account)');
  });
  it('does not warn about a closed request', () => {
    expect(requestAlerts({ status: 'closed', priority: 'high', assigned_to: null }, NOW)).toEqual([]);
  });
});
// END OF FILE
