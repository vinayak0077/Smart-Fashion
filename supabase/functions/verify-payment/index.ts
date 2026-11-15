// verify-payment: called by the browser after Razorpay checkout finishes. The browser's word is NOT trusted:
//   1. the caller must own the order,  2. the checkout signature must be valid,
//   3. Razorpay itself is asked about the payment,  4. amount and currency must equal what we stored.
// Only then is the payment marked paid and the order confirmed (confirmCapturedPayment). The webhook does the same
// independently, so whichever arrives first wins and the other changes nothing.
// Input (JSON): { order_id, access_token?, razorpay_order_id, razorpay_payment_id, razorpay_signature }
// Output: { status: 'paid' | 'pending', order_id, order_number, order_status, payment_status }

import { handle, readJson } from '../_shared/http.ts';
import { optionalUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { findOrderForCaller } from '../_shared/order-access.ts';
import { confirmCapturedPayment, markPaymentFailed } from '../_shared/payments.ts';
import { fetchRazorpayPayment, verifyCheckoutSignature } from '../_shared/razorpay.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { parseAccessToken, parseRazorpayId, parseUuid } from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req, ip }) => {
    const body = await readJson(req);
    const user = await optionalUser(req);
    await enforceRateLimit('verify-payment', [user ? user.id : ip], 30, 600);

    const orderId = parseUuid(body.order_id, 'order_id');
    const providerOrderId = parseRazorpayId(body.razorpay_order_id, 'order', 'razorpay_order_id');
    const providerPaymentId = parseRazorpayId(body.razorpay_payment_id, 'pay', 'razorpay_payment_id');
    const caller = { userId: user ? user.id : null, accessToken: parseAccessToken(body.access_token) };

    // 1. Is this the caller's order, and is this Razorpay order really OUR payment row for it?
    const order = await findOrderForCaller({ orderId }, caller);
    const row = await adminClient()
      .from('payments')
      .select('id')
      .eq('order_id', order.id)
      .eq('provider', 'razorpay')
      .eq('provider_order_id', providerOrderId)
      .maybeSingle();
    if (row.error) throw fromDbError(row.error);
    if (!row.data) throw new AppError('NOT_FOUND');

    // 2. Checkout signature.
    if (!(await verifyCheckoutSignature(providerOrderId, providerPaymentId, body.razorpay_signature))) {
      throw new AppError('PAYMENT_FAILED', 'We could not verify this payment.');
    }

    // 3. Ask Razorpay what really happened.
    const payment = await fetchRazorpayPayment(providerPaymentId);
    if (payment.order_id !== providerOrderId) throw new AppError('PAYMENT_FAILED', 'We could not verify this payment.');

    if (payment.status === 'failed') {
      await markPaymentFailed({
        providerOrderId,
        providerPaymentId,
        code: payment.error_code,
        reason: payment.error_description,
      });
      throw new AppError('PAYMENT_FAILED');
    }

    if (payment.status !== 'captured') {
      // created / authorized: money not captured yet. Nothing is confirmed; the webhook confirms when Razorpay captures it.
      return { status: 'pending', order_id: order.id, order_number: order.order_number, order_status: order.order_status, payment_status: order.payment_status };
    }

    // 4. Captured: confirm (amount and currency are checked against our own payment row inside).
    const done = await confirmCapturedPayment({
      providerOrderId,
      providerPaymentId,
      amountMinor: payment.amount,
      currency: payment.currency,
      method: payment.method || null,
      source: 'checkout',
    });
    return {
      status: 'paid',
      order_id: done.order_id,
      order_number: order.order_number,
      order_status: done.order_status,
      payment_status: done.payment_status,
    };
  }),
);

// END OF FILE
