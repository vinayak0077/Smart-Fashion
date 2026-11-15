/**
 * payment-flow.js (PLAN_P5 005): the checkout sequence as ONE guarded function (PART 5.8 additions):
 *   create order (idempotency key) -> server starts the Razorpay order -> open the hosted window -> ask the server to verify
 *   -> report paid / pending / failed.
 *
 * Safety rules kept here:
 *  - Clicking "Place order" twice while one run is going returns the SAME run: one order, one payment window.
 *  - A failed or closed payment keeps the order (still unpaid). The next run retries payment on the SAME order (start-payment).
 *  - The idempotency key changes only when what is being ordered changes (`fingerprint`), or after an error that proves no order exists.
 *  - The browser's word is never proof: "paid" is reported only when the server's verify-payment answer says so.
 *  - If the server cannot be reached AFTER the window reported success, the result is "pending", never "failed":
 *    the money may have been taken, and the webhook / the confirmation page's polling settle it.
 *
 * Dependencies are passed in, so the sequence is testable without a browser (the page passes checkoutService / buyNowService).
 */
import { userMessage } from '../../core/errors.js';

/** order_status values that mean the order is already confirmed or beyond. */
const SETTLED_STATUSES = new Set(['confirmed', 'processing', 'packed', 'shipped', 'delivered']);
/** order_status values that mean the reservation is gone: paying is no longer possible. */
const DEAD_STATUSES = new Set(['cancelled', 'expired']);
/** Errors from create-order that prove no order was made, so the next try may use a fresh key. */
const NO_ORDER_CODES = new Set(['OUT_OF_STOCK', 'PRICE_CHANGED', 'VALIDATION_FAILED', 'NOT_FOUND', 'CONFIG_MISSING', 'RESERVATION_EXPIRED']);

/**
 * @typedef {{ orderId: string, orderNumber: string, orderStatus?: string, paymentMethod?: string, totalMinor?: number,
 *             expiresAt?: string|null, accessToken?: string, alreadyExists?: boolean }} FlowOrder
 * @typedef {{ kind: 'cod', order: FlowOrder }
 *         | { kind: 'paid', order: FlowOrder }
 *         | { kind: 'pending', order: FlowOrder, note: string }
 *         | { kind: 'failed', order: FlowOrder, message: string, dismissed: boolean, retryable: boolean }
 *         | { kind: 'expired', order: FlowOrder, message: string }} FlowOutcome
 */

/**
 * @param {{
 *   newKey: () => string,
 *   createOrder: (key: string, input: object) => Promise<object>,
 *   startPayment: (orderId: string, accessToken?: string) => Promise<object>,
 *   openWindow: (payment: object, prefill?: object) => Promise<object>,
 *   confirmPayment: (orderId: string, result: object, accessToken?: string) => Promise<{ confirmed: boolean, status: string }>,
 *   onOrder?: (order: FlowOrder) => void,
 * }} deps
 */
export function createPaymentFlow(deps) {
  /** @type {{ key: string, fingerprint: string, order: FlowOrder|null, payment: object|null, startError: string|null }|null} */
  let attempt = null;
  /** @type {Promise<FlowOutcome>|null} */
  let inFlight = null;

  function toOrder(created, previousToken) {
    return {
      orderId: created.orderId,
      orderNumber: created.orderNumber,
      orderStatus: created.orderStatus,
      paymentMethod: created.paymentMethod,
      totalMinor: created.totalMinor,
      expiresAt: created.expiresAt ?? null,
      alreadyExists: Boolean(created.alreadyExists),
      // A repeated request gets NO new token from the server: keep the one from the first answer.
      accessToken: created.accessToken || previousToken || undefined,
    };
  }

  async function doRun(input, { fingerprint = '', prefill } = {}) {
    if (attempt && attempt.fingerprint !== fingerprint) attempt = null;
    if (!attempt) attempt = { key: deps.newKey(), fingerprint, order: null, payment: null, startError: null };
    const current = attempt;

    if (!current.order) {
      let created;
      try {
        created = await deps.createOrder(current.key, input);
      } catch (error) {
        if (NO_ORDER_CODES.has(error?.code) && attempt === current) attempt = null;
        throw error; // the page shows the message and the advice (checkoutErrorAdvice)
      }
      current.order = toOrder(created);
      current.payment = created.payment ?? null;
      current.startError = created.paymentError?.message ?? null;
      deps.onOrder?.(current.order);
    }
    const order = current.order;

    if (order.paymentMethod === 'cod' || input?.paymentMethod === 'cod') return { kind: 'cod', order };
    if (SETTLED_STATUSES.has(order.orderStatus)) return { kind: 'paid', order };
    if (DEAD_STATUSES.has(order.orderStatus)) {
      attempt = null;
      return { kind: 'expired', order, message: 'Your reserved time ran out, so this order was released. Please start again.' };
    }

    // The Razorpay order that came with create-order is used once; every later try asks start-payment (same order).
    let payment = current.payment;
    current.payment = null;
    if (!payment) {
      try {
        payment = await deps.startPayment(order.orderId, order.accessToken);
      } catch (error) {
        if (error?.code === 'RESERVATION_EXPIRED') {
          attempt = null;
          return { kind: 'expired', order, message: 'Your reserved time ran out, so this order was released. Please start again.' };
        }
        return { kind: 'failed', order, message: userMessage(error), dismissed: false, retryable: error?.code !== 'CONFIG_MISSING' };
      }
    }

    let result;
    try {
      result = await deps.openWindow(payment, prefill);
    } catch (error) {
      const dismissed = Boolean(error?.details?.dismissed);
      return {
        kind: 'failed',
        order,
        message: dismissed ? 'The payment was not completed. Your order is saved; you can try paying again.' : userMessage(error),
        dismissed,
        retryable: error?.code !== 'CONFIG_MISSING',
      };
    }

    try {
      const answer = await deps.confirmPayment(order.orderId, result, order.accessToken);
      if (answer?.confirmed === true && answer.status === 'paid') {
        attempt = null;
        return { kind: 'paid', order };
      }
      return { kind: 'pending', order, note: 'We are waiting for your bank to confirm the payment.' };
    } catch (error) {
      if (error?.code === 'PAYMENT_FAILED') {
        return { kind: 'failed', order, message: userMessage(error), dismissed: false, retryable: true };
      }
      // Could not reach the server after the window said it worked: do NOT call this a failure.
      return { kind: 'pending', order, note: 'We could not confirm your payment yet. Do not pay again: we will check and update this order.' };
    }
  }

  return {
    /**
     * Starts (or continues) the checkout. A second call while one is running returns the same run.
     * @param {object} input what checkoutService.createOrder takes
     * @param {{ fingerprint?: string, prefill?: object }} [options] fingerprint: a text that changes when the order's content changes
     * @returns {Promise<FlowOutcome>}
     */
    run(input, options = {}) {
      if (inFlight) return inFlight;
      inFlight = doRun(input, options).finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
    /** True while a run is going (the page keeps the button disabled). */
    isRunning: () => inFlight !== null,
    /** The unpaid order a retry would use, if any. */
    currentOrder: () => attempt?.order ?? null,
    /** Forget the attempt (the next run gets a new key). The old unpaid order simply expires and its stock is released. */
    reset() {
      attempt = null;
    },
  };
}

// END OF FILE
