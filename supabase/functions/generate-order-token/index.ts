// generate-order-token: makes a NEW guest access token for a guest order (the old one stops working).
// Who may ask:
//   * a guest, by proving they know the order number AND the checkout email (CAPTCHA + rate limits, like lookup-guest-order);
//   * a staff member with the permission orders.manage (and second factor), e.g. when a customer lost their link.
// Only guest orders (no account) get tokens: an order that belongs to an account is opened by signing in.
// The token is returned ONCE; the database keeps only its hash. Every issue writes an audit_log row.
// Input (JSON): { order_number, email?, captcha_token? }      Output: { order_number, access_token }

import { handle, readJson } from '../_shared/http.ts';
import { hasPermission, optionalUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { verifyCaptcha } from '../_shared/captcha.ts';
import { newGuestToken } from '../_shared/order-access.ts';
import { timingSafeEqual } from '../_shared/crypto.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { parseEmail, parseOrderNumber } from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req, ip }) => {
    const body = await readJson(req);
    const orderNumber = parseOrderNumber(body.order_number);
    const user = await optionalUser(req);
    const isStaff = user ? await hasPermission(user, 'orders.manage') : false;

    if (!isStaff) {
      await enforceRateLimit('order-token-ip', [ip], 10, 900);
      await enforceRateLimit('order-token-order', [orderNumber], 5, 3600);
    }

    const db = adminClient();
    const found = await db.from('orders').select('id, user_id, contact_email').eq('order_number', orderNumber).maybeSingle();
    if (found.error) throw fromDbError(found.error);

    if (!isStaff) {
      const email = parseEmail(body.email);
      await verifyCaptcha(body.captcha_token, ip);
      const stored = found.data ? String(found.data.contact_email).trim().toLowerCase() : '';
      const same = timingSafeEqual(stored, email);
      if (!found.data || !same) throw new AppError('NOT_FOUND', 'We could not find an order with those details.');
    } else if (!found.data) {
      throw new AppError('NOT_FOUND');
    }

    const order = found.data as { id: string; user_id: string | null };
    if (order.user_id) {
      throw new AppError('VALIDATION_FAILED', 'This order belongs to an account. Please sign in to see it.');
    }

    const audit = await db.from('audit_log').insert({
      actor_id: isStaff && user ? user.id : null,
      actor_role: isStaff ? 'staff' : 'guest',
      action: 'order.access_token_issued',
      entity_type: 'orders',
      entity_id: order.id,
      summary: { via: isStaff ? 'staff' : 'guest_proof' },
    });
    if (audit.error) throw fromDbError(audit.error);

    const { token, hash } = await newGuestToken();
    const upd = await db.from('orders').update({ guest_access_token_hash: hash }).eq('id', order.id);
    if (upd.error) throw fromDbError(upd.error);

    return { order_number: orderNumber, access_token: token };
  }),
);

// END OF FILE
