import { describe, it, expect } from 'vitest';
import { getOrderActions, returnDeadline } from '../../src/pages/lib/order-actions.js';

const NOW = new Date('2026-11-10T12:00:00Z');

describe('getOrderActions', () => {
  it('offers cancel before packing', () => {
    for (const status of ['pending_payment', 'awaiting_confirmation', 'confirmed', 'processing']) {
      const a = getOrderActions({ status }, { now: NOW });
      expect(a.cancel).toBe(true);
      expect(a.requestReturn).toBe(false);
    }
  });
  it('offers a cancellation request when packed', () => {
    const a = getOrderActions({ status: 'packed' }, { now: NOW });
    expect(a.cancel).toBe(false);
    expect(a.requestCancellation).toBe(true);
  });
  it('offers nothing for shipped, cancelled, expired or unknown', () => {
    for (const status of ['shipped', 'cancelled', 'expired', 'weird']) {
      const a = getOrderActions({ status }, { now: NOW });
      expect(a.cancel || a.requestCancellation || a.requestReturn || a.review).toBe(false);
    }
    expect(getOrderActions(null).cancel).toBe(false);
  });
  it('offers return and review inside the window', () => {
    const a = getOrderActions({ status: 'delivered', delivered_at: '2026-11-06T12:00:00Z' }, { returnWindowDays: 7, now: NOW });
    expect(a.requestReturn).toBe(true);
    expect(a.review).toBe(true);
    expect(a.returnWindowClosed).toBe(false);
  });
  it('closes the return after the window but keeps review', () => {
    const a = getOrderActions({ status: 'delivered', delivered_at: '2026-11-01T12:00:00Z' }, { returnWindowDays: 7, now: NOW });
    expect(a.requestReturn).toBe(false);
    expect(a.returnWindowClosed).toBe(true);
    expect(a.review).toBe(true);
  });
  it('respects the setting', () => {
    const order = { status: 'delivered', delivered_at: '2026-11-01T12:00:00Z' };
    expect(getOrderActions(order, { returnWindowDays: 14, now: NOW }).requestReturn).toBe(true);
  });
  it('does not offer a return when delivered_at is missing', () => {
    expect(getOrderActions({ status: 'delivered' }, { now: NOW }).requestReturn).toBe(false);
  });
});

describe('returnDeadline', () => {
  it('adds the days', () => {
    expect(returnDeadline('2026-11-01T00:00:00Z', 7)).toBe('2026-11-08T00:00:00.000Z');
  });
  it('is null for bad input', () => {
    expect(returnDeadline('nope', 7)).toBeNull();
    expect(returnDeadline('2026-11-01T00:00:00Z', -1)).toBeNull();
  });
});
