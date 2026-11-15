/**
 * WishlistRepository (CONTRACTS section 5) on Supabase. Signed-in users only.
 *
 * list() returns plain saved items (ids only). wishlistService turns the product ids into product cards by
 * calling the catalog repository's getSummariesByIds (P2-8), so prices and stock always come from SQL.
 * Adding the same product (and same color/variant) twice is not an error: the second add changes nothing.
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { toAppError } from './errors.js';
import { run, currentUserId } from './query.js';

const MAX_ITEMS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function needId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new AppError('VALIDATION_FAILED', 'That item is not valid.');
  return value;
}

function optionalId(value) {
  return value === null || value === undefined || value === '' ? null : needId(value);
}

/** @returns {import('../../../repositories/types.js').WishlistRepository} */
export function createWishlistRepository() {
  const client = () => getClient();

  async function findWishlistId(userId, signal) {
    const row = await run(client().from('wishlists').select('id').eq('user_id', userId), signal, 'maybe');
    return row?.id ?? null;
  }

  async function ensureWishlistId(userId, signal) {
    const existing = await findWishlistId(userId, signal);
    if (existing) return existing;
    const row = await run(client().from('wishlists').insert({ user_id: userId }).select('id'), signal, 'maybe');
    if (row?.id) return row.id;
    const again = await findWishlistId(userId, signal);
    if (!again) throw new AppError('SERVER_ERROR');
    return again;
  }

  return {
    /** @returns {Promise<Array<{id: string, product_id: string, color_id: string|null, variant_id: string|null, added_at: string}>>} */
    async list(opts = {}) {
      const userId = await currentUserId();
      const wishlistId = await findWishlistId(userId, opts.signal);
      if (!wishlistId) return [];
      const rows = await run(
        client()
          .from('wishlist_items')
          .select('id, product_id, color_id, variant_id, created_at')
          .eq('wishlist_id', wishlistId)
          .order('created_at', { ascending: false })
          .limit(MAX_ITEMS),
        opts.signal,
      );
      return (rows ?? []).map((r) => ({
        id: r.id,
        product_id: r.product_id,
        color_id: r.color_id ?? null,
        variant_id: r.variant_id ?? null,
        added_at: r.created_at,
      }));
    },

    /** @param {{ productId: string, colorId?: string|null, variantId?: string|null }} item */
    async add(item, opts = {}) {
      const productId = needId(item?.productId);
      const row = {
        product_id: productId,
        color_id: optionalId(item?.colorId),
        variant_id: optionalId(item?.variantId),
      };
      const userId = await currentUserId();
      const wishlistId = await ensureWishlistId(userId, opts.signal);
      try {
        let q = client().from('wishlist_items').insert({ wishlist_id: wishlistId, ...row });
        if (opts.signal) q = q.abortSignal(opts.signal);
        const { error } = await q;
        // 23505 = already saved: that is fine, the heart stays filled.
        if (error && error.code !== '23505') throw toAppError(error);
      } catch (err) {
        throw toAppError(err);
      }
    },

    /** Removes the product from the wishlist (every color/variant of it). */
    async remove(productId, opts = {}) {
      const id = needId(productId);
      const userId = await currentUserId();
      const wishlistId = await findWishlistId(userId, opts.signal);
      if (!wishlistId) return;
      await run(client().from('wishlist_items').delete().eq('wishlist_id', wishlistId).eq('product_id', id), opts.signal);
    },

    async clear(opts = {}) {
      const userId = await currentUserId();
      const wishlistId = await findWishlistId(userId, opts.signal);
      if (!wishlistId) return;
      await run(client().from('wishlist_items').delete().eq('wishlist_id', wishlistId), opts.signal);
    },
  };
}

// END OF FILE
