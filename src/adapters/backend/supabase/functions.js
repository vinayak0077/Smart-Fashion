/**
 * Calls a Supabase Edge Function and returns its JSON answer.
 *
 * Every function answers { "error": { code, message, details? } } on failure (CONTRACTS 6e). The
 * Supabase library hides the body of non-2xx answers inside a FunctionsHttpError, so this helper
 * reads the body itself and turns it into an AppError.
 */
import { getClient } from './client.js';
import { toAppError } from './errors.js';
import { AppError } from '../../../core/errors.js';

/**
 * @param {string} name   function name, e.g. 'create-order'
 * @param {Record<string, unknown>} [body]
 * @param {{ signal?: AbortSignal, headers?: Record<string, string> }} [opts]
 * @returns {Promise<any>}
 */
export async function callFunction(name, body = {}, opts = {}) {
  const client = getClient();
  let result;
  try {
    result = await client.functions.invoke(name, {
      body,
      headers: opts.headers,
      signal: opts.signal,
    });
  } catch (err) {
    throw toAppError(err);
  }

  const { data, error } = result;
  if (!error) {
    if (data && typeof data === 'object' && 'error' in data && data.error?.code) throw toAppError(data);
    return data;
  }

  // FunctionsHttpError keeps the Response in error.context
  const response = /** @type {any} */ (error).context;
  if (response && typeof response.json === 'function') {
    try {
      const payload = await response.json();
      if (payload?.error?.code) throw toAppError(payload);
    } catch (inner) {
      if (inner instanceof AppError) throw inner;
    }
    throw toAppError({ status: response.status });
  }
  throw toAppError(error);
}

// END OF FILE
