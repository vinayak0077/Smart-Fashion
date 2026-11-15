import { describe, expect, it } from 'vitest';
import {
  POLL_DELAYS_MS,
  canPayAgain,
  confirmationView,
  deliveryRange,
  deliveryRangeText,
  formatOrderDate,
  isSettled,
  nextPollDelay,
  orderStatusText,
  paymentText,
  printTitle,
  progressSteps,
  trackingLink,
} from '../../src/pages/lib/order-view.js';

describe('confirmationView', () => {
  it('says paid and stops polling for a confirmed online order', () => {
    const v = confirmationView({ order_status: 'confirmed', payment_status: 'paid', payment_method: 'online' });
    expect(v.kind).toBe('paid');
    expect(v.shouldPoll).toBe(false);
  });

  it('says COD placed for a cash on delivery order', () => {
    const v = confirmationView({ order_status: 'confirmed', payment_status: 'unpaid', payment_method: 'cod' });
    expect(v.kind).toBe('cod');
    expect(v.tone).toBe('success');
  });

  it('keeps polling while an online payment is pending, and never says paid', () => {
    const v = confirmationView({ order_status: 'pending_payment', payment_status: 'pending', payment_method: 'online' });
    expect(v.kind).toBe('awaiting_payment');
    expect(v.shouldPoll).toBe(true);
    expect(v.message.toLowerCase()).toContain('do not pay again');
  });

  it('reports a failed payment without polling', () => {
    const v = confirmationView({ order_status: 'pending_payment', payment_status: 'failed', payment_method: 'online' });
    expect(v.kind).toBe('payment_failed');
    expect(v.shouldPoll).toBe(false);
  });

  it('handles cancelled, expired and unreadable orders', () => {
    expect(confirmationView({ order_status: 'cancelled', payment_method: 'online' }).kind).toBe('cancelled');
    expect(confirmationView({ order_status: 'expired', payment_method: 'online' }).kind).toBe('expired');
    expect(confirmationView(null).kind).toBe('unknown');
    expect(confirmationView({}).kind).toBe('unknown');
  });
});

describe('status text and flags', () => {
  it('gives words for known statuses and a safe fallback', () => {
    expect(orderStatusText('shipped')).toBe('Shipped');
    expect(orderStatusText('weird')).toBe('Status unknown');
  });

  it('describes cash on delivery until it is paid', () => {
    expect(paymentText({ payment_method: 'cod', payment_status: 'unpaid' })).toContain('pay when it arrives');
    expect(paymentText({ payment_method: 'cod', payment_status: 'paid' })).toBe('Paid');
    expect(paymentText({ payment_method: 'online', payment_status: 'failed' })).toBe('Payment failed');
  });

  it('knows settled orders and when paying again is possible', () => {
    expect(isSettled({ order_status: 'packed' })).toBe(true);
    expect(isSettled({ order_status: 'pending_payment' })).toBe(false);
    expect(canPayAgain({ order_status: 'pending_payment', payment_method: 'online' })).toBe(true);
    expect(canPayAgain({ order_status: 'pending_payment', payment_method: 'cod' })).toBe(false);
    expect(canPayAgain({ order_status: 'confirmed', payment_method: 'online' })).toBe(false);
  });
});

describe('nextPollDelay', () => {
  it('gives increasing waits and then stops', () => {
    expect(nextPollDelay(0)).toBe(POLL_DELAYS_MS[0]);
    expect(nextPollDelay(POLL_DELAYS_MS.length - 1)).toBe(POLL_DELAYS_MS[POLL_DELAYS_MS.length - 1]);
    expect(nextPollDelay(POLL_DELAYS_MS.length)).toBeNull();
    expect(nextPollDelay(-1)).toBeNull();
    expect(nextPollDelay(1.5)).toBeNull();
  });

  it('stays within about two and a half minutes in total', () => {
    const total = POLL_DELAYS_MS.reduce((a, b) => a + b, 0);
    expect(total <= 150000).toBe(true);
  });
});

describe('dates', () => {
  it('formats a date in India time and tolerates bad input', () => {
    expect(formatOrderDate('2026-11-06T20:00:00Z')).toBe('7 Nov 2026'); // 01:30 on the 7th in India
    expect(formatOrderDate('nonsense')).toBe('');
    expect(formatOrderDate(null)).toBe('');
  });

  it('builds a delivery range from the days the quote gave', () => {
    const range = deliveryRange('2026-11-06T06:00:00Z', 3, 5);
    expect(range.from.toISOString()).toBe('2026-11-09T06:00:00.000Z');
    expect(range.to.toISOString()).toBe('2026-11-11T06:00:00.000Z');
    expect(deliveryRangeText('2026-11-06T06:00:00Z', 3, 5)).toBe('Expected 9 Nov to 11 Nov 2026');
    expect(deliveryRangeText('2026-11-06T06:00:00Z', 2, 2)).toBe('Expected 8 Nov 2026');
  });

  it('refuses an impossible range', () => {
    expect(deliveryRange('2026-11-06T06:00:00Z', 5, 3)).toBeNull();
    expect(deliveryRange('2026-11-06T06:00:00Z', 'x', 3)).toBeNull();
    expect(deliveryRange('bad', 1, 3)).toBeNull();
    expect(deliveryRangeText('2026-11-06T06:00:00Z', 1, 400)).toBe('');
  });
});

describe('progressSteps', () => {
  it('marks steps done up to the current status', () => {
    const steps = progressSteps({ order_status: 'shipped', placed_at: 'a', shipped_at: 'b' });
    expect(steps.map((s) => s.done)).toEqual([true, true, true, false]);
    expect(steps[2].at).toBe('b');
  });

  it('shows only placed for an order still waiting for payment', () => {
    expect(progressSteps({ order_status: 'pending_payment' }).map((s) => s.done)).toEqual([true, false, false, false]);
  });

  it('shows an end state for cancelled and expired orders', () => {
    expect(progressSteps({ order_status: 'cancelled' }).map((s) => s.key)).toEqual(['placed', 'cancelled']);
    expect(progressSteps({ order_status: 'expired' }).map((s) => s.key)).toEqual(['placed', 'expired']);
    expect(progressSteps(null)).toEqual([]);
  });
});

describe('print title and tracking link', () => {
  it('is an Order summary until an invoice number exists', () => {
    expect(printTitle({ invoice_number: null })).toBe('Order summary');
    expect(printTitle({ invoice_number: '  ' })).toBe('Order summary');
    expect(printTitle({ invoice_number: 'SF/26-27/0001' })).toBe('Invoice SF/26-27/0001');
  });

  it('only returns web addresses for tracking', () => {
    expect(trackingLink({ tracking: { url: 'https://courier.example/track/1' } })).toBe('https://courier.example/track/1');
    expect(trackingLink({ tracking: { url: 'javascript:alert(1)' } })).toBeNull();
    expect(trackingLink({})).toBeNull();
  });
});

// END OF FILE
