/**
 * status-labels unit tests (PLAN_P2 file 039): the three maps stay separate and complete (PART 3.3).
 */
import { describe, expect, it } from 'vitest';
import {
  KNOWN_STATUSES,
  orderStatusLabel,
  orderStatusTone,
  paymentStatusLabel,
  paymentStatusTone,
  returnStatusLabel,
  returnStatusTone,
} from '../../src/core/status-labels.js';

const TONES = ['neutral', 'info', 'success', 'warning', 'danger'];

describe('status labels', () => {
  it('every known status has a non-empty label and a valid tone', () => {
    for (const s of KNOWN_STATUSES.order) {
      expect(orderStatusLabel(s).length).toBeGreaterThan(0);
      expect(TONES).toContain(orderStatusTone(s));
    }
    for (const s of KNOWN_STATUSES.payment) {
      expect(paymentStatusLabel(s).length).toBeGreaterThan(0);
      expect(TONES).toContain(paymentStatusTone(s));
    }
    for (const s of KNOWN_STATUSES.return) {
      expect(returnStatusLabel(s).length).toBeGreaterThan(0);
      expect(TONES).toContain(returnStatusTone(s));
    }
  });

  it('covers exactly the statuses of CONTRACTS section 2', () => {
    expect([...KNOWN_STATUSES.order].sort()).toEqual(
      ['awaiting_confirmation', 'cancelled', 'confirmed', 'delivered', 'expired', 'packed', 'pending_payment', 'processing', 'shipped'],
    );
    expect([...KNOWN_STATUSES.payment].sort()).toEqual(['failed', 'paid', 'partially_refunded', 'pending', 'refunded', 'unpaid']);
    expect([...KNOWN_STATUSES.return].sort()).toEqual(
      ['approved', 'closed', 'item_received', 'refund_processing', 'refunded', 'rejected', 'submitted', 'under_review'],
    );
  });

  it('maps the order statuses of PART 3.3 to customer words', () => {
    expect(orderStatusLabel('pending_payment')).toBe('Awaiting payment');
    expect(orderStatusLabel('awaiting_confirmation')).toBe('Order placed');
    expect(orderStatusLabel('confirmed')).toBe('Order placed');
    expect(orderStatusLabel('processing')).toBe('Processing');
    expect(orderStatusLabel('packed')).toBe('Processing');
    expect(orderStatusLabel('shipped')).toBe('Shipped');
    expect(orderStatusLabel('delivered')).toBe('Delivered');
    expect(orderStatusLabel('cancelled')).toBe('Cancelled');
    expect(orderStatusLabel('expired')).toBe('Payment not completed');
  });

  it('keeps the three maps separate: a payment word is not an order status', () => {
    expect(orderStatusLabel('paid')).toBe('Status unavailable');
    expect(paymentStatusLabel('shipped')).toBe('Status unavailable');
    expect(returnStatusLabel('delivered')).toBe('Status unavailable');
    expect(orderStatusLabel('refunded')).toBe('Status unavailable');
  });

  it('unknown or odd values give a safe label, never a crash or a raw database word', () => {
    for (const bad of [undefined, null, 42, '', 'toString', '__proto__', 'constructor', {}]) {
      expect(orderStatusLabel(bad)).toBe('Status unavailable');
      expect(paymentStatusLabel(bad)).toBe('Status unavailable');
      expect(returnStatusLabel(bad)).toBe('Status unavailable');
      expect(orderStatusTone(bad)).toBe('neutral');
    }
  });

  it('no label shows an underscore (raw status words)', () => {
    const all = [
      ...KNOWN_STATUSES.order.map(orderStatusLabel),
      ...KNOWN_STATUSES.payment.map(paymentStatusLabel),
      ...KNOWN_STATUSES.return.map(returnStatusLabel),
    ];
    for (const label of all) expect(label).not.toMatch(/_/);
  });
});

// END OF FILE
