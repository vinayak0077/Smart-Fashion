// @path: tests/unit/order-model.test.js
import { describe, it, expect } from 'vitest';
import {
  allowedNextStatuses, validateStatusChange, validateTracking, validateNote, cleanFilter, cleanSortField,
  ORDER_FILTERS, canEditTracking, canManageOrders, orderAlerts, orderStatusLabel,
} from '../../src/admin/lib/order-model.js';

describe('order-model', () => {
  it('has 13 filters', () => expect(ORDER_FILTERS).toHaveLength(13));
  it('follows PART 3.3 for staff', () => {
    expect(allowedNextStatuses({ order_status: 'confirmed' })).toEqual(['processing', 'cancelled']);
    expect(allowedNextStatuses({ order_status: 'shipped' })).toEqual(['delivered']);
    expect(allowedNextStatuses({ order_status: 'delivered' })).toEqual([]);
    expect(allowedNextStatuses({ order_status: 'expired' })).toEqual([]);
  });
  it('unpaid online orders can only be cancelled', () => {
    expect(allowedNextStatuses({ order_status: 'pending_payment', payment_method: 'online' })).toEqual(['cancelled']);
  });
  it('COD awaiting confirmation can be confirmed', () => {
    expect(allowedNextStatuses({ order_status: 'awaiting_confirmation', payment_method: 'cod' })).toContain('confirmed');
  });
  it('cancel needs a reason', () => {
    const o = { order_status: 'processing' };
    expect(validateStatusChange(o, 'cancelled', '').errors.reason).toBeTruthy();
    expect(validateStatusChange(o, 'cancelled', 'Customer asked by phone').valid).toBe(true);
    expect(validateStatusChange(o, 'packed', '').valid).toBe(true);
  });
  it('refuses illegal moves', () => {
    expect(validateStatusChange({ order_status: 'processing' }, 'delivered', '').errors.status).toBeTruthy();
  });
  it('tracking checks', () => {
    expect(validateTracking({ carrier: 'Delhivery', number: 'DL123456', url: '' }).valid).toBe(true);
    expect(validateTracking({ carrier: '', number: '1' }).valid).toBe(false);
    expect(validateTracking({ carrier: 'X1', number: 'ABC123', url: 'http://a.com' }).errors.url).toBeTruthy();
    expect(validateTracking({ carrier: 'X1', number: 'ABC123', url: 'javascript:alert(1)' }).errors.url).toBeTruthy();
    expect(validateTracking({ carrier: 'X1', number: 'ABC123', url: 'https://a.com/t' }).value.url).toBe('https://a.com/t');
  });
  it('note checks', () => {
    expect(validateNote('  ').valid).toBe(false);
    expect(validateNote('ok').value).toBe('ok');
    expect(validateNote('x'.repeat(1001)).valid).toBe(false);
  });
  it('clean helpers', () => {
    expect(cleanFilter('bogus')).toBe('all');
    expect(cleanFilter('packed')).toBe('packed');
    expect(cleanSortField('x')).toBe('placed_at');
  });
  it('misc', () => {
    expect(canEditTracking({ order_status: 'packed' })).toBe(true);
    expect(canEditTracking({ order_status: 'confirmed' })).toBe(false);
    expect(canManageOrders(['orders.view'])).toBe(false);
    expect(canManageOrders(['orders.manage'])).toBe(true);
    expect(orderAlerts({ requires_attention: true, payment_status: 'failed' })).toEqual(['Needs attention', 'Payment failed']);
    expect(orderStatusLabel('expired')).toBe('Payment not completed');
  });
});

// END OF FILE
