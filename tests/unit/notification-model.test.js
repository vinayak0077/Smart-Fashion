// @path: tests/unit/notification-model.test.js
import { describe, expect, it } from 'vitest';
import { badgeText, isUuid, normalizeSeverity, notificationHref, shapeNotification, shapeNotificationList, timeAgo } from '../../src/admin/lib/notification-model.js';

const ID = '123e4567-e89b-12d3-a456-426614174000';

describe('notification-model', () => {
  it('knows a uuid', () => {
    expect(isUuid(ID)).toBe(true);
    expect(isUuid('abc')).toBe(false);
    expect(isUuid(null)).toBe(false);
  });

  it('normalizes severity', () => {
    expect(normalizeSeverity('critical')).toBe('critical');
    expect(normalizeSeverity('warning')).toBe('warning');
    expect(normalizeSeverity('whatever')).toBe('info');
  });

  it('links an order notification to the order page', () => {
    expect(notificationHref({ order_id: ID })).toBe(`/admin/order-details.html?id=${ID}`);
  });

  it('links entities by type and refuses bad ids', () => {
    expect(notificationHref({ entity_type: 'support_request', entity_id: ID })).toBe(`/admin/request-details.html?id=${ID}`);
    expect(notificationHref({ entity_type: 'product', entity_id: ID })).toBe(`/admin/product-edit.html?id=${ID}`);
    expect(notificationHref({ entity_type: 'order', entity_id: '../x' })).toBeNull();
    expect(notificationHref({ entity_type: 'unknown', entity_id: ID })).toBeNull();
    expect(notificationHref({})).toBeNull();
  });

  it('writes the time as words', () => {
    const now = Date.parse('2026-11-10T12:00:00Z');
    expect(timeAgo('2026-11-10T11:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-11-10T11:55:00Z', now)).toBe('5 min ago');
    expect(timeAgo('2026-11-10T09:00:00Z', now)).toBe('3 h ago');
    expect(timeAgo('2026-11-08T12:00:00Z', now)).toBe('2 days ago');
    expect(timeAgo('nonsense', now)).toBe('');
  });

  it('writes the badge', () => {
    expect(badgeText(0)).toBe('');
    expect(badgeText(7)).toBe('7');
    expect(badgeText(250)).toBe('99+');
    expect(badgeText('x')).toBe('');
  });

  it('shapes rows', () => {
    const row = { id: ID, type: 'order_paid', title: 'New order', body: null, severity: 'warning', is_read: false, resolved_at: null, order_id: ID, created_at: '2026-11-10T10:00:00Z' };
    const shaped = shapeNotification(row);
    expect(shaped.title).toBe('New order');
    expect(shaped.body).toBe('');
    expect(shaped.severityLabel).toBe('Warning');
    expect(shaped.isRead).toBe(false);
    expect(shaped.href).toBe(`/admin/order-details.html?id=${ID}`);
    expect(shapeNotificationList(null)).toEqual([]);
    expect(shapeNotificationList([row])).toHaveLength(1);
  });
});

// END OF FILE
