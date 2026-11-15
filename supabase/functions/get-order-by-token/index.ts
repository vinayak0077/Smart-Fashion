// get-order-by-token: a guest opens THEIR order with the order number + the access token they got when the order was made.
// The token is the proof (the database keeps only its hash). A wrong number and a wrong token give the SAME answer (NOT_FOUND).
// Limits: per IP, and per order number, so guessing tokens is slow. No CAPTCHA: the token is long and random.
// Input (JSON): { order_number, access_token }      Output: { order }  (customer-safe order JSON, same shape as lookup-guest-order)

import { handle, readJson } from '../_shared/http.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { customerOrderJson, findOrderForCaller } from '../_shared/order-access.ts';
import { AppError } from '../_shared/errors.ts';
import { parseOrderNumber } from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req, ip }) => {
    const body = await readJson(req);
    const orderNumber = parseOrderNumber(body.order_number);
    const token = typeof body.access_token === 'string' ? body.access_token.trim() : '';
    // Tokens are random text; refuse anything empty or absurdly long before touching the database.
    if (token.length < 16 || token.length > 200) throw new AppError('NOT_FOUND', 'We could not find that order.');

    await enforceRateLimit('guest-token-ip', [ip], 30, 900);
    await enforceRateLimit('guest-token-order', [orderNumber], 20, 3600);

    // Not signed in here: only the token counts. findOrderForCaller throws NOT_FOUND for "no such order" and "wrong token".
    const order = await findOrderForCaller({ orderNumber }, { userId: null, accessToken: token });
    return { order: await customerOrderJson(order.id) };
  }),
);

// END OF FILE
