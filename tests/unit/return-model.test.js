// @path: tests/unit/return-model.test.js
import { describe, expect, it } from 'vitest';
import {
  allowedNextStatuses, canReceiveItem, canStartRefund, cleanSortField, cleanStatusFilter, cleanTypeFilter, parseRupees,
  refundableMinor, validateDecision, validateNote, validateRefund, windowWords, canManageReturns, canManageRefunds,
} from '../../src/admin/lib/return-model.js';

describe('return-model', () => {
  it('lets staff follow the review steps only', () => {
    expect(allowedNextStatuses({ status: 'submitted', request_type: 'return' })).toEqual(['under_review', 'rejected']);
    expect(allowedNextStatuses({ status: 'refund_processing', request_type: 'return' })).toEqual([]);
    expect(allowedNextStatuses({ status: 'under_review', request_type: 'refund' })).not.toContain('refunded');
  });
  it('never offers "item received" for a cancellation or refund request', () => {
    expect(allowedNextStatuses({ status: 'approved', request_type: 'return' })).toContain('item_received');
    expect(allowedNextStatuses({ status: 'approved', request_type: 'cancellation' })).toEqual(['closed']);
  });
  it('needs a reason to reject', () => {
    const req = { status: 'under_review', request_type: 'return' };
    expect(validateDecision(req, 'rejected', '').errors.reason).toBeTruthy();
    expect(validateDecision(req, 'rejected', 'Item was worn').valid).toBe(true);
    expect(validateDecision(req, 'approved', '').valid).toBe(true);
    expect(validateDecision(req, 'refunded', '').errors.status).toBeTruthy();
  });
  it('only an approved return can be received', () => {
    expect(canReceiveItem({ status: 'approved', request_type: 'return' })).toBe(true);
    expect(canReceiveItem({ status: 'approved', request_type: 'refund' })).toBe(false);
    expect(canReceiveItem({ status: 'submitted', request_type: 'return' })).toBe(false);
  });
  it('counts refundable money without failed refunds', () => {
    const order = { total_minor: 100000 };
    expect(refundableMinor(order, [])).toBe(100000);
    expect(refundableMinor(order, [{ status: 'processed', amount_minor: 30000 }, { status: 'failed', amount_minor: 50000 }])).toBe(70000);
    expect(refundableMinor(order, [{ status: 'processed', amount_minor: 100000 }])).toBe(0);
    expect(refundableMinor(null, [])).toBe(0);
  });
  it('allows a refund only when approved or received and money is left', () => {
    expect(canStartRefund({ status: 'approved', request_type: 'refund' }, 100)).toBe(true);
    expect(canStartRefund({ status: 'approved', request_type: 'refund' }, 0)).toBe(false);
    expect(canStartRefund({ status: 'submitted', request_type: 'refund' }, 100)).toBe(false);
    expect(canStartRefund({ status: 'item_received', request_type: 'return' }, 100)).toBe(true);
    expect(canStartRefund({ status: 'item_received', request_type: 'refund' }, 100)).toBe(false);
  });
  it('parses rupees with whole-number maths', () => {
    expect(parseRupees('499')).toBe(49900);
    expect(parseRupees('499.5')).toBe(49950);
    expect(parseRupees('499.05')).toBe(49905);
    expect(parseRupees('0.1')).toBe(10);
    expect(parseRupees('1e3')).toBeNull();
    expect(parseRupees('-5')).toBeNull();
    expect(parseRupees('1.234')).toBeNull();
    expect(parseRupees('')).toBeNull();
  });
  it('checks a refund amount and reason', () => {
    expect(validateRefund({ amountText: '500', reason: 'Item returned' }, 50000).valid).toBe(true);
    expect(validateRefund({ amountText: '500.01', reason: 'Item returned' }, 50000).errors.amount).toBeTruthy();
    expect(validateRefund({ amountText: '0', reason: 'Item returned' }, 50000).errors.amount).toBeTruthy();
    expect(validateRefund({ amountText: '10', reason: 'no' }, 50000).errors.reason).toBeTruthy();
    expect(validateRefund({ amountText: '12.50', reason: 'Item returned' }, 50000).value.amount_minor).toBe(1250);
  });
  it('checks notes', () => {
    expect(validateNote('').valid).toBe(false);
    expect(validateNote('ok').value).toBe('ok');
    expect(validateNote('x'.repeat(1001)).valid).toBe(false);
  });
  it('cleans filters and sort fields', () => {
    expect(cleanStatusFilter('approved')).toBe('approved');
    expect(cleanStatusFilter('hack')).toBe('all');
    expect(cleanTypeFilter('return')).toBe('return');
    expect(cleanTypeFilter('x')).toBe('all');
    expect(cleanSortField('status')).toBe('status');
    expect(cleanSortField('; drop')).toBe('created_at');
  });
  it('describes the return window', () => {
    expect(windowWords('2026-11-01T00:00:00Z', '2026-11-04T00:00:00Z')).toContain('inside');
    expect(windowWords('2026-11-01T00:00:00Z', '2026-11-20T00:00:00Z')).toContain('outside');
    expect(windowWords(null, '2026-11-20T00:00:00Z')).toContain('unknown');
  });
  it('checks permissions', () => {
    expect(canManageReturns(['returns.manage'])).toBe(true);
    expect(canManageReturns(['returns.view'])).toBe(false);
    expect(canManageRefunds(['refunds.manage'])).toBe(true);
    expect(canManageRefunds(undefined)).toBe(false);
  });
});

// END OF FILE
