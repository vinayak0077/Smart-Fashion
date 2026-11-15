// validate-coupon: shows what a coupon would do to a cart. Preview only: create-order decides the real total.
// Input (JSON): { items: [{variant_id, quantity}], coupon_code, pincode?, shipping_method?, payment_method? }
// Output: { quote }  (the quote_cart result; quote.coupon says valid or the reason it is not)
// Rate limited: 30 checks per 10 minutes per signed-in user (or per IP for guests).

import { handle, readJson } from '../_shared/http.ts';
import { optionalUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { parseCoupon, parseItems, parsePin, parseShippingMethod } from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req, ip }) => {
    const body = await readJson(req);
    const user = await optionalUser(req);
    await enforceRateLimit('coupon', [user ? user.id : ip], 30, 600);

    const items = parseItems(body.items);
    const coupon = parseCoupon(body.coupon_code);
    if (!coupon) throw new AppError('VALIDATION_FAILED', 'Please enter a coupon code.', { field: 'coupon_code' });
    const pincode = body.pincode === undefined || body.pincode === null || body.pincode === '' ? null : parsePin(body.pincode);
    const paymentMethod = body.payment_method === 'cod' ? 'cod' : 'online';

    const { data, error } = await adminClient().rpc('quote_cart', {
      items,
      coupon_code: coupon,
      pincode,
      shipping_method: parseShippingMethod(body.shipping_method),
      payment_method: paymentMethod,
      customer_id: user ? user.id : null,
    });
    if (error) throw fromDbError(error);
    return { quote: data };
  }),
);

// END OF FILE
