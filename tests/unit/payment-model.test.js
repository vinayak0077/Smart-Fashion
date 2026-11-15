// @path: tests/unit/payment-model.test.js
import { describe, expect, it } from 'vitest';
import {
  canReconcile,
  failureWords,
  formatNet,
  isCod,
  isPaid,
  needsAttention,
  paymentStatusLabel,
  paymentTone,
  providerLabel,
  refundWords,
  shortRef,
  validatePaymentNote,
  withNet,
} from '../../src/admin/lib/payment-model.js';

describe('payment-model: words and tones', () => {
  it('gives plain words for known statuses and a tidy fallback for unknown ones', () => {
    expect(paymentStatusLabel('captured')).toBe('Paid');
    expect(paymentStatusLabel('some_new_state')).toBe('Some new state');
    expect(paymentStatusLabel('')).toBe('Unknown');
  });

  it('names providers', () => {
    expect(providerLabel('razorpay')).toBe('Razorpay');
    expect(providerLabel('COD')).toBe('Cash on Delivery');
    expect(providerLabel('stripe')).toBe('Stripe');
  });

  it('picks a badge tone', () => {
    expect(paymentTone('captured')).toBe('good');
    expect(paymentTone('failed')).toBe('bad');
    expect(paymentTone('pending')).toBe('warn');
    expect(paymentTone('cancelled')).toBe('neutral');
  });

  it('knows which statuses count as paid', () => {
    expect(isPaid('captured')).toBe(true);
    expect(isPaid('refunded')).toBe(true);
    expect(isPaid('pending')).toBe(false);
    expect(isPaid('failed')).toBe(false);
  });
});

describe('payment-model: attention and reconcile rules', () => {
  it('flags failed online payments and open Cash on Delivery', () => {
    expect(needsAttention({ provider: 'razorpay', status: 'failed' })).toBe(true);
    expect(needsAttention({ provider: 'cod', status: 'awaiting_confirmation' })).toBe(true);
    expect(needsAttention({ provider: 'razorpay', status: 'captured' })).toBe(false);
    expect(needsAttention()).toBe(false);
  });

  it('lets staff reconcile only open Cash on Delivery payments', () => {
    expect(isCod({ provider: 'cod' })).toBe(true);
    expect(isCod({ method: 'cod' })).toBe(true);
    expect(canReconcile({ provider: 'cod', status: 'awaiting_confirmation' })).toBe(true);
    expect(canReconcile({ provider: 'cod', status: 'collected' })).toBe(false);
    expect(canReconcile({ provider: 'razorpay', status: 'pending' })).toBe(false);
    expect(canReconcile({ provider: 'razorpay', status: 'failed' })).toBe(false);
  });
});

describe('payment-model: references and refunds', () => {
  it('shortens long provider ids and keeps short ones', () => {
    expect(shortRef('pay_Abc123XyZ45')).toBe('...3XyZ45');
    expect(shortRef('abc123')).toBe('abc123');
    expect(shortRef(null)).toBe('');
  });

  it('describes refunds from the amounts', () => {
    expect(refundWords({ amount_minor: 100000, refunded_minor: 0 })).toBe('No refund');
    expect(refundWords({ amount_minor: 100000 })).toBe('No refund');
    expect(refundWords({ amount_minor: 100000, refunded_minor: 100000 })).toBe('Fully refunded (₹1,000)');
    expect(refundWords({ amount_minor: 100000, refunded_minor: 25050 })).toBe('Partly refunded (₹250.50 of ₹1,000)');
  });
});

describe('payment-model: failure words', () => {
  it('is empty for a payment that did not fail', () => {
    expect(failureWords({ status: 'captured' })).toBe('');
  });

  it('uses a known code, then the provider reason, then a fallback', () => {
    expect(failureWords({ status: 'failed', failure_code: 'card_declined' })).toBe('The card was declined.');
    expect(failureWords({ status: 'failed', failure_reason: '  Bank   said no ' })).toBe('Bank said no');
    expect(failureWords({ status: 'failed' })).toBe('The provider reported a failure without a reason.');
  });

  it('keeps long reasons short', () => {
    expect(failureWords({ status: 'failed', failure_reason: 'x'.repeat(500) }).length).toBe(200);
  });
});

describe('payment-model: note form', () => {
  it('accepts a normal note and tidies spaces', () => {
    const r = validatePaymentNote({ note: '  Cash   received by courier  ', reference: ' RCPT 42 ' });
    expect(r.ok).toBe(true);
    expect(r.value).toEqual({ note: 'Cash received by courier', reference: 'RCPT 42' });
  });

  it('refuses a missing or too long note and a too long reference', () => {
    expect(validatePaymentNote({ note: 'ab' }).errors.note).toBeTruthy();
    expect(validatePaymentNote({ note: 'x'.repeat(501) }).errors.note).toBeTruthy();
    expect(validatePaymentNote({ note: 'fine note', reference: 'r'.repeat(61) }).errors.reference).toBeTruthy();
  });

  it('can make the note optional', () => {
    expect(validatePaymentNote({ note: '' }, { noteRequired: false }).ok).toBe(true);
  });
});

describe('payment-model: summary', () => {
  it('works out the net amount and copes with bad input', () => {
    expect(withNet({ collected_minor: 500000, refunded_minor: 120000 }).net_minor).toBe(380000);
    expect(withNet({}).net_minor).toBe(0);
    expect(withNet({ collected_minor: 100, refunded_minor: 300 }).net_minor).toBe(-200);
  });

  it('formats a negative net with a minus sign', () => {
    expect(formatNet(380000)).toBe('₹3,800');
    expect(formatNet(-20000)).toBe('-₹200');
    expect(formatNet(null)).toBe('');
  });
});
// END OF FILE
