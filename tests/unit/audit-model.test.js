// @path: tests/unit/audit-model.test.js
import { describe, expect, it } from 'vitest';
import { actionLabel, dayStartIso, entityLabel, nextDayStartIso, sanitizeSearch, sanitizeToken, shapeAuditRow, shortId, summarizeChanges } from '../../src/admin/lib/audit-model.js';

describe('audit-model', () => {
  it('cleans search text', () => {
    expect(sanitizeSearch('  a,b(c)%*  d  ')).toBe('a b c d');
    expect(sanitizeSearch(null)).toBe('');
    expect(sanitizeSearch('x'.repeat(200))).toHaveLength(80);
  });

  it('cleans tokens', () => {
    expect(sanitizeToken('order_items; drop')).toBe('order_itemsdrop');
    expect(sanitizeToken('a.b-c_d')).toBe('a.b-c_d');
  });

  it('writes labels', () => {
    expect(actionLabel('order.status_changed')).toBe('Order status changed');
    expect(actionLabel('')).toBe('');
    expect(entityLabel('order_items')).toBe('order items');
    expect(shortId('123e4567-e89b')).toBe('123e4567');
    expect(shortId(null)).toBe('');
  });

  it('lists changed fields from before and after', () => {
    const changes = summarizeChanges({ before: { status: 'draft', price: 100 }, after: { status: 'published', price: 100, name: 'Shirt' } });
    expect(changes).toHaveLength(3);
    expect(changes[0]).toEqual({ field: 'status', before: 'draft', after: 'published' });
    expect(changes[2]).toEqual({ field: 'name', before: '\u2014', after: 'Shirt' });
  });

  it('accepts a flat summary and ignores bad ones', () => {
    expect(summarizeChanges({ role: 'owner' })).toEqual([{ field: 'role', before: '\u2014', after: 'owner' }]);
    expect(summarizeChanges(null)).toEqual([]);
    expect(summarizeChanges([1, 2])).toEqual([]);
    expect(summarizeChanges({})).toEqual([]);
  });

  it('hides secrets and shortens long values', () => {
    const [a] = summarizeChanges({ after: { guest_access_token_hash: 'abc' } });
    expect(a.after).toBe('[hidden]');
    const [b] = summarizeChanges({ after: { note: 'x'.repeat(500) } });
    expect(b.after).toHaveLength(121);
  });

  it('shapes a row', () => {
    const row = shapeAuditRow({ id: 5, occurred_at: '2026-11-10T10:00:00Z', actor_id: null, actor_role: null, action: 'order.status_changed', entity_type: 'orders', entity_id: 'abcdef123456', summary: { after: { status: 'packed' } }, is_demo: true });
    expect(row.actorRole).toBe('system');
    expect(row.actionLabel).toBe('Order status changed');
    expect(row.entityShort).toBe('abcdef12');
    expect(row.changes).toHaveLength(1);
    expect(row.isDemo).toBe(true);
    expect(shapeAuditRow({ id: 6, actor_id: '123e4567-e89b' }).actorRole).toBe('staff');
  });

  it('turns an India day into bounds', () => {
    expect(dayStartIso('2026-11-10')).toBe('2026-11-10T00:00:00+05:30');
    expect(nextDayStartIso('2026-11-30')).toBe('2026-12-01T00:00:00+05:30');
    expect(nextDayStartIso('2026-12-31')).toBe('2027-01-01T00:00:00+05:30');
    expect(dayStartIso('2026-02-30')).toBeNull();
    expect(dayStartIso('nope')).toBeNull();
    expect(nextDayStartIso(undefined)).toBeNull();
  });
});

// END OF FILE
