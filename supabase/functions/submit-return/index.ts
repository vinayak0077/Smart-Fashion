// submit-return: a signed-in customer asks to return items of THEIR OWN delivered order (D17). All rules live in the
// database function create_return_tx (015): order delivered, inside the return window setting, quantities not above what was bought,
// someone else's order -> NOT_FOUND, same idempotency key twice -> the same request comes back (created = false).
// Guests cannot start a return here (they have no account); they use /contact.
//
// Input (JSON): { order_id: uuid, reason_code: text, reason_text?: text <= 2000,
//                 items: [{ order_item_id: uuid, quantity: 1..99 }] (1 to 50 lines),
//                 evidence_paths?: text[] (max 5, files already uploaded to the private return-evidence bucket),
//                 idempotency_key: uuid }
// Output: { result: { return_id, status, created } }
// Errors: VALIDATION_FAILED, NOT_FOUND, CONFIG_MISSING (return window not set), RATE_LIMITED, AUTH_REQUIRED.
// ASSUMED (not checked): the bucket path layout of return-evidence is not verified here, only length and shape (the database
// function also refuses ".."). Who may read those files is decided by the storage policies (migration 001500).

import { handle, readJson } from '../_shared/http.ts';
import { requireUser } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { asObject, parseText, parseUuid } from '../_shared/validate.ts';

function parseReturnItems(value: unknown): { order_item_id: string; quantity: number }[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AppError('VALIDATION_FAILED', 'Choose at least one item to return.', { field: 'items' });
  }
  if (value.length > 50) throw new AppError('VALIDATION_FAILED', 'Too many items.', { field: 'items' });
  return value.map((line) => {
    const row = asObject(line, 'items');
    const q = row.quantity;
    if (typeof q !== 'number' || !Number.isInteger(q) || q < 1 || q > 99) {
      throw new AppError('VALIDATION_FAILED', 'Quantity must be a whole number from 1 to 99.', { field: 'quantity' });
    }
    return { order_item_id: parseUuid(row.order_item_id, 'order_item_id'), quantity: q };
  });
}

function parseEvidencePaths(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 5) {
    throw new AppError('VALIDATION_FAILED', 'You can attach up to 5 photos.', { field: 'evidence_paths' });
  }
  return value.map((p) => {
    if (typeof p !== 'string' || p.length === 0 || p.length > 300 || p.includes('..') || !/^[A-Za-z0-9._\/-]+$/.test(p)) {
      throw new AppError('VALIDATION_FAILED', 'A photo is not valid.', { field: 'evidence_paths' });
    }
    return p;
  });
}

Deno.serve(
  handle(async ({ req }) => {
    const user = await requireUser(req);
    await enforceRateLimit('submit-return', [user.id], 5, 3600);

    const body = asObject(await readJson(req));

    const { data, error } = await adminClient().rpc('create_return_tx', {
      p_idempotency_key: parseUuid(body.idempotency_key, 'idempotency_key'),
      p_user_id: user.id,
      p_order_id: parseUuid(body.order_id, 'order_id'),
      p_reason_code: parseText(body.reason_code, 'reason_code', { max: 40 }),
      p_reason_text: parseText(body.reason_text, 'reason_text', { max: 2000, optional: true }),
      p_items: parseReturnItems(body.items),
      p_evidence_paths: parseEvidencePaths(body.evidence_paths),
    });
    if (error) throw fromDbError(error);
    return { result: data };
  }),
);

// END OF FILE
