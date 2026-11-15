/**
 * CartRepository (CONTRACTS section 5) on Supabase. Signed-in users only; guests keep their cart in
 * browser storage (src/core/storage.js, handled by cartService).
 *
 * A cart line is ONLY { variant_id, quantity } (CONTRACTS 0 rule 7): prices and stock are never stored here.
 * Quantity per line is 1 to 100 (database CHECK). Stock limits are the service's and the server's job.
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { run, currentUserId } from './query.js';

export const MAX_LINE_QUANTITY = 100;
export const MAX_LINES = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Checks lines, merges duplicate variants (quantities added, capped) and drops quantity 0 or less.
 * @param {Array<{variant_id: string, quantity: number}>} lines
 * @returns {Array<{variant_id: string, quantity: number}>}
 */
export function normalizeLines(lines) {
  if (!Array.isArray(lines)) throw new AppError('VALIDATION_FAILED', 'The cart is not valid.');
  const byVariant = new Map();
  for (const line of lines) {
    const id = line?.variant_id;
    const qty = Number(line?.quantity);
    if (typeof id !== 'string' || !UUID.test(id) || !Number.isInteger(qty)) {
      throw new AppError('VALIDATION_FAILED', 'The cart is not valid.');
    }
    if (qty < 1) continue;
    byVariant.set(id, Math.min(MAX_LINE_QUANTITY, (byVariant.get(id) ?? 0) + qty));
  }
  if (byVariant.size > MAX_LINES) throw new AppError('VALIDATION_FAILED', 'The cart has too many different items.');
  return [...byVariant].map(([variant_id, quantity]) => ({ variant_id, quantity }));
}

/** @returns {import('../../../repositories/types.js').CartRepository} */
export function createCartRepository() {
  const client = () => getClient();

  async function findCartId(userId, signal) {
    const row = await run(client().from('carts').select('id').eq('user_id', userId), signal, 'maybe');
    return row?.id ?? null;
  }

  async function ensureCartId(userId, signal) {
    const existing = await findCartId(userId, signal);
    if (existing) return existing;
    const row = await run(client().from('carts').insert({ user_id: userId }).select('id'), signal, 'maybe');
    if (row?.id) return row.id;
    // Another tab created it at the same moment: read it.
    const again = await findCartId(userId, signal);
    if (!again) throw new AppError('SERVER_ERROR');
    return again;
  }

  async function readLines(cartId, signal) {
    const rows = await run(
      client().from('cart_items').select('variant_id, quantity').eq('cart_id', cartId).order('created_at'),
      signal,
    );
    return (rows ?? []).map((r) => ({ variant_id: r.variant_id, quantity: r.quantity }));
  }

  /** Writes exactly these lines: adds and updates first, then removes what is no longer wanted. */
  async function writeLines(cartId, lines, signal) {
    if (lines.length > 0) {
      await run(
        client()
          .from('cart_items')
          .upsert(lines.map((l) => ({ cart_id: cartId, variant_id: l.variant_id, quantity: l.quantity })), { onConflict: 'cart_id,variant_id' }),
        signal,
      );
    }
    let remove = client().from('cart_items').delete().eq('cart_id', cartId);
    if (lines.length > 0) remove = remove.not('variant_id', 'in', `(${lines.map((l) => l.variant_id).join(',')})`);
    await run(remove, signal);
  }

  return {
    /** @returns {Promise<Array<{variant_id: string, quantity: number}>>} */
    async load(opts = {}) {
      const userId = await currentUserId();
      const cartId = await findCartId(userId, opts.signal);
      return cartId ? readLines(cartId, opts.signal) : [];
    },

    /** Makes the account cart exactly equal to `lines`. Returns the saved lines. */
    async replace(lines, opts = {}) {
      const clean = normalizeLines(lines);
      const userId = await currentUserId();
      const cartId = await ensureCartId(userId, opts.signal);
      await writeLines(cartId, clean, opts.signal);
      return clean;
    },

    /** Adds guest lines to the account cart (same variant: quantities add, capped). Returns the merged lines. */
    async merge(guestLines, opts = {}) {
      const incoming = normalizeLines(guestLines);
      const userId = await currentUserId();
      const cartId = await ensureCartId(userId, opts.signal);
      const existing = await readLines(cartId, opts.signal);
      const merged = normalizeLines([...existing, ...incoming]);
      await writeLines(cartId, merged, opts.signal);
      return merged;
    },
  };
}

// END OF FILE
