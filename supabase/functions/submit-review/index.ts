// submit-review: a signed-in customer writes or edits a review (D16). Rules live in the database function submit_review_tx:
//   verified purchase only (a delivered order item), one review per product, an edit goes back to "pending" moderation.
//
// Input (JSON): { product_id: uuid, rating: 1..5, title?: text <= 100, text: text 10..2000, idempotency_key: uuid }
// Output: { result: { review_id, status: 'pending'|'approved'|..., edited, replay } }
// Errors: VALIDATION_FAILED, NOT_FOUND (no such product), FORBIDDEN (not bought / not delivered / cannot edit), RATE_LIMITED.
// ASSUMED (auth.ts not seen): requireUser(req) returns an object with .id.

import { handle, readJson } from '../_shared/http.ts';
import { requireUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { asObject, parseText, parseUuid } from '../_shared/validate.ts';

Deno.serve(
  handle(async ({ req }) => {
    const user = await requireUser(req);
    await enforceRateLimit('submit-review', [user.id], 10, 3600);

    const body = asObject(await readJson(req));
    const rating = body.rating;
    if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new AppError('VALIDATION_FAILED', 'Please choose a rating from 1 to 5 stars.', { field: 'rating' });
    }

    const { data, error } = await adminClient().rpc('submit_review_tx', {
      p_user_id: user.id,
      p_product_id: parseUuid(body.product_id, 'product_id'),
      p_rating: rating,
      p_title: parseText(body.title, 'title', { max: 100, optional: true }),
      p_body: parseText(body.text, 'text', { min: 10, max: 2000 }),
      p_idempotency_key: parseUuid(body.idempotency_key, 'idempotency_key'),
    });
    if (error) throw fromDbError(error);
    return { result: data };
  }),
);

// END OF FILE
