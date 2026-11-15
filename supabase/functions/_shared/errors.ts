// Standard error handling for every Edge Function (PART 3.7).
// Wire format: { "error": { "code", "message", "details?" } }. Never a stack trace, never SQL text.
// Pure code (no Deno-only calls), so it is unit-tested in tests/unit/edge-shared.test.js.

export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'OUT_OF_STOCK'
  | 'PRICE_CHANGED'
  | 'COUPON_INVALID'
  | 'COUPON_EXPIRED'
  | 'COUPON_MIN_ORDER'
  | 'COUPON_NOT_ELIGIBLE'
  | 'COUPON_LIMIT_REACHED'
  | 'COUPON_ALREADY_USED'
  | 'COUPON_NOT_STARTED'
  | 'CONFIG_MISSING'
  | 'NETWORK'
  | 'RATE_LIMITED'
  | 'CONFLICT_VERSION'
  | 'PAYMENT_FAILED'
  | 'SERVER_ERROR';

export const ERROR_STATUS: Record<ErrorCode, number> = {
  AUTH_REQUIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 400,
  OUT_OF_STOCK: 409,
  PRICE_CHANGED: 409,
  COUPON_INVALID: 422,
  COUPON_EXPIRED: 422,
  COUPON_MIN_ORDER: 422,
  COUPON_NOT_ELIGIBLE: 422,
  COUPON_LIMIT_REACHED: 422,
  COUPON_ALREADY_USED: 422,
  COUPON_NOT_STARTED: 422,
  CONFIG_MISSING: 503,
  NETWORK: 502,
  RATE_LIMITED: 429,
  CONFLICT_VERSION: 409,
  PAYMENT_FAILED: 502,
  SERVER_ERROR: 500,
};

const DEFAULT_MESSAGE: Record<ErrorCode, string> = {
  AUTH_REQUIRED: 'Please sign in to continue.',
  FORBIDDEN: 'You do not have permission to do that.',
  NOT_FOUND: 'We could not find that.',
  VALIDATION_FAILED: 'Some of the information is not valid. Please check it and try again.',
  OUT_OF_STOCK: 'One or more items are no longer available in the quantity you asked for.',
  PRICE_CHANGED: 'The price of your order changed. Please review your cart.',
  COUPON_INVALID: 'That coupon code is not valid.',
  COUPON_EXPIRED: 'That coupon has expired.',
  COUPON_MIN_ORDER: 'Your order is below the minimum amount for that coupon.',
  COUPON_NOT_ELIGIBLE: 'That coupon cannot be used on this order.',
  COUPON_LIMIT_REACHED: 'That coupon has reached its usage limit.',
  COUPON_ALREADY_USED: 'You have already used that coupon.',
  COUPON_NOT_STARTED: 'That coupon is not active yet.',
  CONFIG_MISSING: 'This part of the store is not set up yet. Please try again later.',
  NETWORK: 'A network problem stopped that. Please try again.',
  RATE_LIMITED: 'Too many attempts. Please wait a little and try again.',
  CONFLICT_VERSION: 'This was changed by someone else. Please reload and try again.',
  PAYMENT_FAILED: 'The payment could not be completed. Please try again.',
  SERVER_ERROR: 'Something went wrong on our side. Please try again.',
};

const CODES = new Set<string>(Object.keys(ERROR_STATUS));

export class AppError extends Error {
  code: ErrorCode;
  status: number;
  details?: Record<string, unknown>;
  constructor(code: ErrorCode, message?: string, details?: Record<string, unknown>) {
    const safeCode: ErrorCode = CODES.has(code) ? code : 'SERVER_ERROR';
    super(message || DEFAULT_MESSAGE[safeCode]);
    this.name = 'AppError';
    this.code = safeCode;
    this.status = ERROR_STATUS[safeCode];
    if (details && Object.keys(details).length > 0) this.details = details;
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

/** The JSON body sent to the browser. */
export function toErrorBody(err: AppError): { error: { code: string; message: string; details?: Record<string, unknown> } } {
  const error: { code: string; message: string; details?: Record<string, unknown> } = { code: err.code, message: err.message };
  if (err.details) error.details = err.details;
  return { error };
}

// Texts that our own SQL functions put after "CODE: " are written for people. We still only pass them on when they
// look like plain sentences, so a raw database message can never leak by accident.
const PLAIN_TEXT = /^[A-Za-z0-9 ,.'()\-]{1,200}$/;
const PASS_TEXT_CODES = new Set<ErrorCode>(['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND']);

function pickDetails(raw: unknown): Record<string, unknown> | undefined {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2000) return undefined;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined;
    const out: Record<string, unknown> = {};
    for (const key of ['variant_id', 'available', 'requested', 'expected_total_minor', 'actual_total_minor']) {
      const v = (parsed as Record<string, unknown>)[key];
      if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
      else if (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)) out[key] = v;
    }
    return Object.keys(out).length ? out : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Turns an error from the database (PostgREST shape: { message, details, hint, code }) into an AppError.
 * Our SQL functions raise messages that start with a code, e.g. "OUT_OF_STOCK: <id>".
 * Anything else becomes SERVER_ERROR with generic text (the real text is only for the server log).
 */
export function fromDbError(err: unknown): AppError {
  const e = (err && typeof err === 'object' ? err : {}) as { message?: unknown; details?: unknown };
  const message = typeof e.message === 'string' ? e.message : '';
  const m = /^([A-Z][A-Z_]{2,40}):\s*([\s\S]*)$/.exec(message);
  if (!m) return new AppError('SERVER_ERROR');
  let code = m[1];
  const rest = m[2].trim();
  let extra: Record<string, unknown> | undefined;
  if (code === 'RESERVATION_EXPIRED') {
    code = 'OUT_OF_STOCK';
    extra = { reason: 'reservation_expired' };
  } else if (code === 'SETUP_REQUIRED') {
    code = 'CONFIG_MISSING';
  }
  if (!CODES.has(code)) return new AppError('SERVER_ERROR');
  const typed = code as ErrorCode;
  const details = { ...(pickDetails(e.details) || {}), ...(extra || {}) };
  const text = PASS_TEXT_CODES.has(typed) && PLAIN_TEXT.test(rest) ? rest : undefined;
  return new AppError(typed, text, details);
}

/** Anything thrown becomes an AppError. Unknown errors are generic. */
export function toAppError(err: unknown): AppError {
  if (isAppError(err)) return err;
  if (err instanceof DOMException && err.name === 'TimeoutError') return new AppError('NETWORK');
  return new AppError('SERVER_ERROR');
}

/** One line of JSON for the server log (visible in the Supabase dashboard). Never includes request bodies or secrets. */
export function logError(requestId: string, where: string, err: unknown): void {
  const e = (err && typeof err === 'object' ? err : {}) as { message?: unknown; code?: unknown; name?: unknown };
  console.error(
    JSON.stringify({
      level: 'error',
      requestId,
      where,
      name: typeof e.name === 'string' ? e.name : undefined,
      code: typeof e.code === 'string' ? e.code : undefined,
      message: typeof e.message === 'string' ? e.message.slice(0, 300) : String(err).slice(0, 300),
    }),
  );
}

// END OF FILE
