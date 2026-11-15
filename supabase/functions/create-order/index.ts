// create-order: checks the request, frees expired stock holds, creates the order in ONE database transaction
// (create_order_tx re-prices the cart, reserves stock, snapshots items and address), then, for online payment,
// creates the Razorpay order. The browser never decides a price: it may only send the total it SAW (expected_total_minor)
// so a changed price is refused with PRICE_CHANGED.
//
// Input (JSON): { idempotency_key, items:[{variant_id,quantity}], customer:{name,email,phone}, shipping_address, billing_address?,
//                 coupon_code?, shipping_method?, payment_method:'online'|'cod', expected_total_minor?, captcha_token? }
// Output: { order_id, order_number, order_status, payment_method, total_minor, expires_at, already_exists,
//           access_token (guests, first call only, else null), payment (online: what the browser needs to open Razorpay, else null),
//           payment_error? (online order made, but Razorpay could not start: call start-payment to retry) }

import { handle, readJson } from '../_shared/http.ts';
import { optionalUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { verifyCaptcha } from '../_shared/captcha.ts';
import { newGuestToken } from '../_shared/order-access.ts';
import { startRazorpayPayment, type RazorpayCheckoutPayload } from '../_shared/payments.ts';
import { AppError, fromDbError, isAppError, logError } from '../_shared/errors.ts';
import {
  asObject,
  parseAddress,
  parseCoupon,
  parseEmail,
  parseItems,
  parseOptionalMinor,
  parsePaymentMethod,
  parsePhone,
  parseShippingMethod,
  parseText,
  parseUuid,
} from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req, ip, requestId }) => {
    const body = await readJson(req);
    const user = await optionalUser(req);

    await enforceRateLimit('create-order', [user ? user.id : ip], 10, 600);
    if (!user) await verifyCaptcha(body.captcha_token, ip); // signed-in customers skip the guest CAPTCHA

    // 1. Validate everything again on the server.
    const idempotencyKey = parseUuid(body.idempotency_key, 'idempotency_key');
    const items = parseItems(body.items);
    const c = asObject(body.customer, 'customer');
    const customer = {
      name: parseText(c.name, 'name', { max: 100 }) as string,
      email: parseEmail(c.email),
      phone: parsePhone(c.phone),
    };
    const shipping = parseAddress(body.shipping_address, 'shipping_address');
    const billing = body.billing_address === undefined || body.billing_address === null ? null : parseAddress(body.billing_address, 'billing_address');
    const paymentMethod = parsePaymentMethod(body.payment_method);

    const db = adminClient();

    // 2. Lazy release: give back stock held by unpaid orders whose time ran out (PART 3.4, D10).
    const lazy = await db.rpc('release_expired_reservations', {});
    if (lazy.error) logError(requestId, 'lazy-release', lazy.error); // not fatal: the cron job also does this

    // 3. Guests get a new access token; the database stores only its hash.
    const guest = user ? null : await newGuestToken();

    // 4. The order itself (one transaction in the database).
    const created = await db.rpc('create_order_tx', {
      p_idempotency_key: idempotencyKey,
      p_items: items,
      p_customer: customer,
      p_shipping_address: shipping,
      p_billing_address: billing,
      p_coupon_code: parseCoupon(body.coupon_code),
      p_shipping_method: parseShippingMethod(body.shipping_method),
      p_payment_method: paymentMethod,
      p_user_id: user ? user.id : null,
      p_guest_access_token_hash: guest ? guest.hash : null,
      p_expected_total_minor: parseOptionalMinor(body.expected_total_minor, 'expected_total_minor'),
    });
    if (created.error) throw fromDbError(created.error);
    const order = created.data as {
      order_id: string;
      order_number: string;
      order_status: string;
      payment_method: string;
      total_minor: number;
      expires_at: string | null;
      already_exists: boolean;
    };
    if (!order || !order.order_id) throw new AppError('SERVER_ERROR');

    // 4b. COD orders are placed now (no payment step), so queue the 'order_placed' email here.
    // Same dedupe_key as after-paid.ts, so an order never gets two of these emails. A failure here never fails the order.
    if (order.payment_method === 'cod') {
      const queued = await db.from('email_outbox').upsert(
        {
          template: 'order_placed',
          to_email: customer.email,
          to_user_id: user ? user.id : null,
          related_order_id: order.order_id,
          payload: { order_number: order.order_number, amount_minor: Number(order.total_minor) },
          dedupe_key: `order_placed:${order.order_id}`,
        },
        { onConflict: 'dedupe_key', ignoreDuplicates: true },
      );
      if (queued.error) logError(requestId, 'queue-cod-email', queued.error);
    }

    // 5. Online payment: open (or re-open) the Razorpay order for the stored total.
    let payment: RazorpayCheckoutPayload | null = null;
    let paymentError: { code: string; message: string } | null = null;
    if (order.payment_method === 'online' && order.order_status === 'pending_payment') {
      try {
        payment = await startRazorpayPayment(order.order_id);
      } catch (err) {
        if (!isAppError(err)) logError(requestId, 'start-payment', err);
        const e = isAppError(err) ? err : new AppError('SERVER_ERROR');
        paymentError = { code: e.code, message: e.message };
      }
    }

    return {
      ...order,
      // A repeated request cannot get a token back (only its hash exists): the first answer had it, or use generate-order-token.
      access_token: guest && !order.already_exists ? guest.token : null,
      payment,
      ...(paymentError ? { payment_error: paymentError } : {}),
    };
  }),
);

// END OF FILE
