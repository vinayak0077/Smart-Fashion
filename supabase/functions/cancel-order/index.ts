// cancel-order: a signed-in customer cancels THEIR OWN order (D17). All rules live in the database function transition_order:
//   before packing (pending_payment, awaiting_confirmation, confirmed, processing) -> cancelled at once, stock released or put back,
//   packed -> only a REQUEST is recorded and the order is flagged for staff (requested = true),
//   shipped, delivered, cancelled, expired -> VALIDATION_FAILED. Someone else's order -> NOT_FOUND. A PAID order is flagged "refund needed".
// Guests cannot cancel here (they have no account); they use /contact.
//
// Input (JSON): { order_id: uuid, reason: text 3..500 }
// Output: { result: { order_id, from_status, to_status, changed, requested } }
// ASSUMED (auth.ts not seen): requireUser(req) returns an object with .id, like optionalUser in create-order.

import { handle, readJson } from '../_shared/http.ts';
import { requireUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { fromDbError } from '../_shared/errors.ts';
import { asObject, parseText, parseUuid } from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req }) => {
    const user = await requireUser(req);
    await enforceRateLimit('cancel-order', [user.id], 10, 600);

    const body = asObject(await readJson(req));
    const orderId = parseUuid(body.order_id, 'order_id');
    const reason = parseText(body.reason, 'reason', { min: 3, max: 500 }) as string;

    const { data, error } = await adminClient().rpc('transition_order', {
      p_order_id: orderId,
      p_to_status: 'cancelled',
      p_reason: reason,
      p_actor_id: user.id,
      p_actor_type: 'customer',
    });
    if (error) throw fromDbError(error);
    return { result: data };
  }),
);

// END OF FILE
