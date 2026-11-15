// start-payment (added to the plan): lets a customer pay again on the SAME pending order
// (payment failed, window closed, or create-order could not reach Razorpay). Stock stays held until the order expires.
// Input (JSON): { order_id, access_token? }   (signed-in owner, or the guest access token)
// Output: { payment: { key_id, provider_order_id, amount_minor, currency, order_number } }

import { handle, readJson } from '../_shared/http.ts';
import { optionalUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { findOrderForCaller } from '../_shared/order-access.ts';
import { startRazorpayPayment } from '../_shared/payments.ts';
import { logError } from '../_shared/errors.ts';
import { parseAccessToken, parseUuid } from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req, ip, requestId }) => {
    const body = await readJson(req);
    const user = await optionalUser(req);
    await enforceRateLimit('start-payment', [user ? user.id : ip], 20, 600);

    const orderId = parseUuid(body.order_id, 'order_id');
    const caller = { userId: user ? user.id : null, accessToken: parseAccessToken(body.access_token) };
    await findOrderForCaller({ orderId }, caller); // NOT_FOUND unless the caller owns it

    // If the time ran out, the order is expired now and startRazorpayPayment refuses it.
    const lazy = await adminClient().rpc('release_expired_reservations', {});
    if (lazy.error) logError(requestId, 'lazy-release', lazy.error);

    return { payment: await startRazorpayPayment(orderId) };
  }),
);

// END OF FILE
