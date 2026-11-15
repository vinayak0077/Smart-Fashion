/**
 * Small helpers shared by the Supabase data adapters (files 011 onward).
 * (catalog.js, written first, keeps its own private copies of run/chunk/publicUrl; they behave the same.)
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { unwrap, toAppError } from './errors.js';

/**
 * Runs one Supabase query and returns its data, or throws an AppError.
 * @param {any} builder  a query builder that has NOT been awaited yet
 * @param {AbortSignal} [signal]
 * @param {'maybe'|undefined} [mode]  'maybe' returns null instead of an error when no row matches
 */
export async function run(builder, signal, mode) {
  try {
    let b = signal ? builder.abortSignal(signal) : builder;
    if (mode === 'maybe') b = b.maybeSingle();
    return unwrap(await b);
  } catch (err) {
    throw toAppError(err);
  }
}

/** Like run, but also returns the exact row count (query must be built with { count: 'exact' }). */
export async function runWithCount(builder, signal) {
  try {
    const b = signal ? builder.abortSignal(signal) : builder;
    const result = await b;
    if (result?.error) throw toAppError(result.error);
    return { data: result.data ?? [], count: result.count ?? 0 };
  } catch (err) {
    throw toAppError(err);
  }
}

/** @template T @param {T[]} list @param {number} size @returns {T[][]} */
export function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Public URL of a file in a PUBLIC bucket, or null when there is no path. */
export function publicUrl(bucket, path) {
  if (!path) return null;
  return getClient().storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

/**
 * Id of the signed-in user, read from the stored session (no network call).
 * @returns {Promise<string>}
 * @throws {AppError} AUTH_REQUIRED when nobody is signed in
 */
export async function currentUserId() {
  try {
    const { data } = await getClient().auth.getSession();
    const id = data?.session?.user?.id;
    if (id) return id;
  } catch (err) {
    throw toAppError(err);
  }
  throw new AppError('AUTH_REQUIRED');
}

export const BUCKETS = Object.freeze({ products: 'product-images', content: 'content-images' });

// END OF FILE
