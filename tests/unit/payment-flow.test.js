import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/core/errors.js';
import { createPaymentFlow } from '../../src/pages/lib/payment-flow.js';

/** RESERVATION_EXPIRED is not in the app's error list yet (CONTRACTS 6d), so it is a plain error with a code here. */
const codeError = (code) => Object.assign(new Error(code), { code });

const INPUT = { paymentMethod: 'online', address: { pincode: '411001' } };
const RESULT = { razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' };
const PAYMENT = { razorpayOrderId: 'order_1', keyId: 'rzp_test_x', amount_minor: 129900, currency: 'INR' };

function created(extra = {}) {
  return {
    orderId: 'o-1',
    orderNumber: 'SF-100001',
    orderStatus: 'pending_payment',
    paymentMethod: 'online',
    totalMinor: 129900,
    expiresAt: '2026-11-06T10:00:00Z',
    alreadyExists: false,
    accessToken: 'tok_abcdefghijklmnop',
    payment: PAYMENT,
    paymentError: null,
    ...extra,
  };
}

function makeDeps(over = {}) {
  let n = 0;
  return {
    newKey: vi.fn(() => `key-${(n += 1)}-aaaaaaaaaaaaaaaa`),
    createOrder: vi.fn(async () => created()),
    startPayment: vi.fn(async () => PAYMENT),
    openWindow: vi.fn(async () => RESULT),
    confirmPayment: vi.fn(async () => ({ confirmed: true, status: 'paid' })),
    onOrder: vi.fn(),
    ...over,
  };
}

describe('online payment', () => {
  it('creates the order, opens the window, asks the server, and reports paid', async () => {
    const deps = makeDeps();
    const flow = createPaymentFlow(deps);
    const out = await flow.run(INPUT, { fingerprint: 'a', prefill: { email: 'a@b.co' } });
    expect(out.kind).toBe('paid');
    expect(deps.createOrder).toHaveBeenCalledTimes(1);
    expect(deps.startPayment).not.toHaveBeenCalled(); // the Razorpay order came with create-order
    expect(deps.openWindow).toHaveBeenCalledWith(PAYMENT, { email: 'a@b.co' });
    expect(deps.confirmPayment).toHaveBeenCalledWith('o-1', RESULT, 'tok_abcdefghijklmnop');
    expect(deps.onOrder).toHaveBeenCalledWith(expect.objectContaining({ orderNumber: 'SF-100001', accessToken: 'tok_abcdefghijklmnop' }));
  });

  it('a double click makes ONE order and ONE window', async () => {
    const deps = makeDeps();
    const flow = createPaymentFlow(deps);
    const a = flow.run(INPUT, { fingerprint: 'a' });
    const b = flow.run(INPUT, { fingerprint: 'a' });
    expect(flow.isRunning()).toBe(true);
    const [x, y] = await Promise.all([a, b]);
    expect(x).toBe(y);
    expect(deps.createOrder).toHaveBeenCalledTimes(1);
    expect(deps.openWindow).toHaveBeenCalledTimes(1);
    expect(flow.isRunning()).toBe(false);
  });

  it('a window the person closes keeps the order; the retry uses start-payment on the SAME order', async () => {
    const deps = makeDeps({
      openWindow: vi
        .fn()
        .mockRejectedValueOnce(new AppError('PAYMENT_FAILED', 'closed', { dismissed: true }))
        .mockResolvedValueOnce(RESULT),
    });
    const flow = createPaymentFlow(deps);
    const first = await flow.run(INPUT, { fingerprint: 'a' });
    expect(first).toMatchObject({ kind: 'failed', dismissed: true, retryable: true });
    expect(flow.currentOrder().orderNumber).toBe('SF-100001');

    const second = await flow.run(INPUT, { fingerprint: 'a' });
    expect(second.kind).toBe('paid');
    expect(deps.createOrder).toHaveBeenCalledTimes(1); // no second order
    expect(deps.startPayment).toHaveBeenCalledWith('o-1', 'tok_abcdefghijklmnop');
    expect(deps.newKey).toHaveBeenCalledTimes(1); // same idempotency key
  });

  it('a failed payment is reported as failed and can be retried', async () => {
    const deps = makeDeps({ openWindow: vi.fn().mockRejectedValue(new AppError('PAYMENT_FAILED', 'The payment failed. You can try again.')) });
    const out = await createPaymentFlow(deps).run(INPUT, { fingerprint: 'a' });
    expect(out).toMatchObject({ kind: 'failed', dismissed: false, retryable: true });
  });

  it('when the server says the payment failed, the order stays unpaid and retryable', async () => {
    const deps = makeDeps({ confirmPayment: vi.fn().mockRejectedValue(new AppError('PAYMENT_FAILED')) });
    const out = await createPaymentFlow(deps).run(INPUT, { fingerprint: 'a' });
    expect(out.kind).toBe('failed');
  });

  it('a verification the server has not settled is pending, not paid', async () => {
    const deps = makeDeps({ confirmPayment: vi.fn(async () => ({ confirmed: false, status: 'pending' })) });
    const out = await createPaymentFlow(deps).run(INPUT, { fingerprint: 'a' });
    expect(out.kind).toBe('pending');
  });

  it('a network error AFTER the window worked is pending, never failed', async () => {
    const deps = makeDeps({ confirmPayment: vi.fn().mockRejectedValue(new AppError('NETWORK')) });
    const out = await createPaymentFlow(deps).run(INPUT, { fingerprint: 'a' });
    expect(out.kind).toBe('pending');
    expect(out.note).toMatch(/do not pay again/i);
  });

  it('never says paid unless the server says paid', async () => {
    for (const answer of [{ confirmed: true, status: 'pending' }, { confirmed: false, status: 'paid' }, undefined, {}]) {
      const deps = makeDeps({ confirmPayment: vi.fn(async () => answer) });
      const out = await createPaymentFlow(deps).run(INPUT, { fingerprint: 'a' });
      expect(out.kind).toBe('pending');
    }
  });

  it('when Razorpay could not start, the order exists and the run asks start-payment', async () => {
    const deps = makeDeps({
      createOrder: vi.fn(async () => created({ payment: null, paymentError: { code: 'NETWORK', message: 'x' } })),
      startPayment: vi.fn().mockRejectedValueOnce(new AppError('PAYMENT_FAILED', 'Could not start')).mockResolvedValueOnce(PAYMENT),
    });
    const flow = createPaymentFlow(deps);
    const first = await flow.run(INPUT, { fingerprint: 'a' });
    expect(first).toMatchObject({ kind: 'failed', retryable: true });
    expect(deps.openWindow).not.toHaveBeenCalled();
    const second = await flow.run(INPUT, { fingerprint: 'a' });
    expect(second.kind).toBe('paid');
    expect(deps.createOrder).toHaveBeenCalledTimes(1);
  });

  it('a payment setup that is missing is not retryable', async () => {
    const deps = makeDeps({ openWindow: vi.fn().mockRejectedValue(new AppError('CONFIG_MISSING', 'Online payment is not set up yet.')) });
    const out = await createPaymentFlow(deps).run(INPUT, { fingerprint: 'a' });
    expect(out).toMatchObject({ kind: 'failed', retryable: false });
  });

  it('keeps the guest token from the first answer when a repeat has none', async () => {
    const deps = makeDeps({
      openWindow: vi.fn().mockRejectedValueOnce(new AppError('PAYMENT_FAILED', 'closed', { dismissed: true })).mockResolvedValueOnce(RESULT),
    });
    const flow = createPaymentFlow(deps);
    await flow.run(INPUT, { fingerprint: 'a' });
    expect(flow.currentOrder().accessToken).toBe('tok_abcdefghijklmnop');
    await flow.run(INPUT, { fingerprint: 'a' });
    expect(deps.confirmPayment).toHaveBeenCalledWith('o-1', RESULT, 'tok_abcdefghijklmnop');
  });
});

describe('idempotency key', () => {
  it('changes when the order content changes', async () => {
    const deps = makeDeps({ openWindow: vi.fn().mockRejectedValue(new AppError('PAYMENT_FAILED', 'closed', { dismissed: true })) });
    const flow = createPaymentFlow(deps);
    await flow.run(INPUT, { fingerprint: 'cart-1' });
    await flow.run(INPUT, { fingerprint: 'cart-2' });
    expect(deps.newKey).toHaveBeenCalledTimes(2);
    expect(deps.createOrder).toHaveBeenCalledTimes(2);
    expect(deps.createOrder.mock.calls[0][0]).not.toBe(deps.createOrder.mock.calls[1][0]);
  });

  it('is dropped after an error that proves no order was made, and kept after a network error', async () => {
    const deps = makeDeps({
      createOrder: vi
        .fn()
        .mockRejectedValueOnce(new AppError('OUT_OF_STOCK'))
        .mockRejectedValueOnce(new AppError('NETWORK'))
        .mockResolvedValue(created()),
    });
    const flow = createPaymentFlow(deps);
    await expect(flow.run(INPUT, { fingerprint: 'a' })).rejects.toMatchObject({ code: 'OUT_OF_STOCK' });
    await expect(flow.run(INPUT, { fingerprint: 'a' })).rejects.toMatchObject({ code: 'NETWORK' });
    await flow.run(INPUT, { fingerprint: 'a' });
    const keys = deps.createOrder.mock.calls.map((c) => c[0]);
    expect(keys[0]).not.toBe(keys[1]); // fresh key after OUT_OF_STOCK
    expect(keys[1]).toBe(keys[2]); // same key after a network error, so a hidden success is not doubled
  });

  it('reset() gives the next run a new key', async () => {
    const deps = makeDeps();
    const flow = createPaymentFlow(deps);
    await flow.run(INPUT, { fingerprint: 'a' });
    flow.reset();
    expect(flow.currentOrder()).toBeNull();
    await flow.run(INPUT, { fingerprint: 'a' });
    expect(deps.createOrder).toHaveBeenCalledTimes(2);
  });
});

describe('cash on delivery and settled orders', () => {
  it('COD creates the order and never opens a payment window', async () => {
    const deps = makeDeps({ createOrder: vi.fn(async () => created({ paymentMethod: 'cod', orderStatus: 'awaiting_confirmation', payment: null })) });
    const out = await createPaymentFlow(deps).run({ paymentMethod: 'cod' }, { fingerprint: 'a' });
    expect(out.kind).toBe('cod');
    expect(deps.openWindow).not.toHaveBeenCalled();
    expect(deps.startPayment).not.toHaveBeenCalled();
  });

  it('a repeated request that finds the order already confirmed reports paid without a new window', async () => {
    const deps = makeDeps({ createOrder: vi.fn(async () => created({ orderStatus: 'confirmed', alreadyExists: true, payment: null })) });
    const out = await createPaymentFlow(deps).run(INPUT, { fingerprint: 'a' });
    expect(out.kind).toBe('paid');
    expect(deps.openWindow).not.toHaveBeenCalled();
  });

  it('an expired or cancelled order is reported as expired and the attempt is cleared', async () => {
    const deps = makeDeps({ createOrder: vi.fn(async () => created({ orderStatus: 'expired', alreadyExists: true, payment: null })) });
    const flow = createPaymentFlow(deps);
    const out = await flow.run(INPUT, { fingerprint: 'a' });
    expect(out.kind).toBe('expired');
    expect(flow.currentOrder()).toBeNull();
  });

  it('start-payment refusing because the time ran out is reported as expired', async () => {
    const deps = makeDeps({
      createOrder: vi.fn(async () => created({ payment: null })),
      startPayment: vi.fn().mockRejectedValue(codeError('RESERVATION_EXPIRED')),
    });
    const out = await createPaymentFlow(deps).run(INPUT, { fingerprint: 'a' });
    expect(out.kind).toBe('expired');
  });
});

// END OF FILE
