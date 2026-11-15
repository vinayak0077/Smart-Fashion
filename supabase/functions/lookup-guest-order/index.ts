// lookup-guest-order: a guest finds their order with order number + the email used at checkout.
// Protected by CAPTCHA (when configured) and two rate limits (per IP, and per order number, so guessing is slow).
// A wrong order number and a wrong email give the SAME answer (NOT_FOUND): nothing reveals which part was wrong.
// Input (JSON): { order_number, email, captcha_token? }      Output: { order }  (customer-safe order JSON)

import { handle, readJson } from '../_shared/http.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { verifyCaptcha } from '../_shared/captcha.ts';
import { customerOrderJson } from '../_shared/order-access.ts';
import { timingSafeEqual } from '../_shared/crypto.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { parseEmail, parseOrderNumber } from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req, ip }) => {
    const body = await readJson(req);
    const orderNumber = parseOrderNumber(body.order_number);
    const email = parseEmail(body.email);

    await enforceRateLimit('guest-lookup-ip', [ip], 10, 900);
    await enforceRateLimit('guest-lookup-order', [orderNumber], 10, 3600);
    await verifyCaptcha(body.captcha_token, ip);

    const { data, error } = await adminClient().from('orders').select('id, contact_email').eq('order_number', orderNumber).maybeSingle();
    if (error) throw fromDbError(error);
    // Compare even when no order was found, so both cases take about the same time.
    const stored = data ? String(data.contact_email).trim().toLowerCase() : '';
    const same = timingSafeEqual(stored, email);
    if (!data || !same) throw new AppError('NOT_FOUND', 'We could not find an order with those details.');

    return { order: await customerOrderJson(data.id as string) };
  }),
);

// END OF FILE
