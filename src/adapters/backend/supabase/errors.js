/**
 * Translates anything the Supabase library, Postgres or an Edge Function can throw into an AppError.
 * Raw database text never escapes (CONTRACTS section 0, rule 4).
 *
 * Postgres messages written by our SQL functions start with an application code
 * ("OUT_OF_STOCK: ...", "COUPON_EXPIRED: ..."). Only that code and, for a few codes, a short plain
 * sentence is passed on.
 */
import { AppError, ERROR_CODES, isAppError, isAbortError, codeFromHttpStatus } from '../../../core/errors.js';

const KNOWN = new Set(Object.values(ERROR_CODES ?? {}));

/** Codes whose short sentence after the code is safe to show a person. */
const SHOW_TEXT = new Set(['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND']);

/** Database codes that have no browser equivalent (P1-40). */
const ALIASES = { RESERVATION_EXPIRED: 'OUT_OF_STOCK', SETUP_REQUIRED: 'CONFIG_MISSING' };

/**
 * Reads "CODE: text" at the start of a database message.
 * @param {unknown} message
 * @returns {{ code: string, text: string, detail?: unknown }|null}
 */
export function parseDbMessage(message) {
  if (typeof message !== 'string') return null;
  const m = /^([A-Z][A-Z_]{2,40}):\s*(.*)$/s.exec(message.trim());
  if (!m) return null;
  const rawCode = m[1];
  const code = ALIASES[rawCode] ?? rawCode;
  if (!KNOWN.has(code) && !code.startsWith('COUPON_')) return null;
  return { code, text: m[2].split('\n')[0].slice(0, 160), rawCode };
}

/**
 * @param {unknown} err  anything thrown or returned as an error
 * @returns {AppError}
 */
export function toAppError(err) {
  if (isAppError(err)) return err;
  if (isAbortError(err)) return new AppError('NETWORK', undefined, { aborted: true });

  const e = /** @type {any} */ (err ?? {});

  // Edge Function answered with the standard envelope: { error: { code, message, details? } }
  const envelope = e?.error && typeof e.error === 'object' ? e.error : null;
  if (envelope?.code) {
    const code = KNOWN.has(envelope.code) ? envelope.code : 'SERVER_ERROR';
    return new AppError(code, typeof envelope.message === 'string' ? envelope.message : undefined, envelope.details);
  }

  // Postgres / PostgREST error (rpc, select, insert)
  const dbText = typeof e.message === 'string' ? e.message : '';
  const parsed = parseDbMessage(dbText);
  if (parsed) {
    const extra = parsed.rawCode === 'RESERVATION_EXPIRED' ? { reason: 'reservation_expired' } : undefined;
    return new AppError(parsed.code, SHOW_TEXT.has(parsed.code) ? parsed.text : undefined, extra);
  }
  if (e.code === '42501' || /row-level security|permission denied/i.test(dbText)) return new AppError('FORBIDDEN');
  if (e.code === 'PGRST116') return new AppError('NOT_FOUND');
  if (e.code === '23505') return new AppError('VALIDATION_FAILED', 'That already exists.');
  if (e.code === '23503' || e.code === '23514' || e.code === '22P02') return new AppError('VALIDATION_FAILED');

  // Supabase Auth errors
  const status = typeof e.status === 'number' ? e.status : undefined;
  if (e.name === 'AuthApiError' || e.name === 'AuthRetryableFetchError' || e.__isAuthError) {
    if (/invalid login credentials|invalid_credentials/i.test(dbText + (e.code ?? ''))) {
      return new AppError('AUTH_REQUIRED', 'Email or password is not correct.');
    }
    if (/email not confirmed|email_not_confirmed/i.test(dbText + (e.code ?? ''))) {
      return new AppError('AUTH_REQUIRED', 'Please confirm your email first. Check your inbox.');
    }
    if (status === 429 || e.code === 'over_request_rate_limit' || e.code === 'over_email_send_rate_limit') {
      return new AppError('RATE_LIMITED');
    }
    if (e.name === 'AuthRetryableFetchError') return new AppError('NETWORK');
    return new AppError(codeFromHttpStatus(status ?? 400));
  }

  // Edge Function transport errors (supabase-js FunctionsHttpError / FetchError / RelayError)
  if (e.name === 'FunctionsFetchError' || e.name === 'FunctionsRelayError') return new AppError('NETWORK');
  if (e.name === 'TypeError' && /fetch|network/i.test(dbText)) return new AppError('NETWORK');
  if (status) return new AppError(codeFromHttpStatus(status));

  return new AppError('SERVER_ERROR');
}

/**
 * Throws a translated error when a Supabase result carries one; otherwise returns its data.
 * @template T
 * @param {{ data: T, error: unknown }} result
 * @returns {T}
 */
export function unwrap(result) {
  if (result?.error) throw toAppError(result.error);
  return result.data;
}

// END OF FILE
