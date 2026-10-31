/**
 * errors.js  -  one error type for the whole app (PART 3.7).
 * Wire format everywhere: { error: { code, message, details? } }
 * Stack traces and SQL text never reach the screen.
 */

export const ERROR_CODES = Object.freeze({
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  OUT_OF_STOCK: 'OUT_OF_STOCK',
  PRICE_CHANGED: 'PRICE_CHANGED',
  COUPON_INVALID: 'COUPON_INVALID',
  COUPON_EXPIRED: 'COUPON_EXPIRED',
  COUPON_MIN_ORDER: 'COUPON_MIN_ORDER',
  COUPON_NOT_ELIGIBLE: 'COUPON_NOT_ELIGIBLE',
  COUPON_LIMIT_REACHED: 'COUPON_LIMIT_REACHED',
  COUPON_ALREADY_USED: 'COUPON_ALREADY_USED',
  COUPON_NOT_STARTED: 'COUPON_NOT_STARTED',
  CONFIG_MISSING: 'CONFIG_MISSING',
  NETWORK: 'NETWORK',
  RATE_LIMITED: 'RATE_LIMITED',
  CONFLICT_VERSION: 'CONFLICT_VERSION',
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  SERVER_ERROR: 'SERVER_ERROR',
});

const KNOWN = new Set(Object.values(ERROR_CODES));

/** Friendly default message for each code (shown to customers). */
const DEFAULT_MESSAGES = Object.freeze({
  AUTH_REQUIRED: 'Please sign in to continue.',
  FORBIDDEN: 'You do not have permission to do that.',
  NOT_FOUND: 'We could not find what you were looking for.',
  VALIDATION_FAILED: 'Please check the highlighted fields and try again.',
  OUT_OF_STOCK: 'Sorry, this item is out of stock.',
  PRICE_CHANGED: 'The price of an item changed. Please review your cart.',
  COUPON_INVALID: 'This coupon code is not valid.',
  COUPON_EXPIRED: 'This coupon has expired.',
  COUPON_MIN_ORDER: 'Your order is below the minimum amount for this coupon.',
  COUPON_NOT_ELIGIBLE: 'This coupon does not apply to the items in your cart.',
  COUPON_LIMIT_REACHED: 'This coupon has reached its usage limit.',
  COUPON_ALREADY_USED: 'You have already used this coupon.',
  COUPON_NOT_STARTED: 'This coupon is not active yet.',
  CONFIG_MISSING: 'This feature is not set up yet.',
  NETWORK: 'We could not reach the server. Check your connection and try again.',
  RATE_LIMITED: 'Too many attempts. Please wait a moment and try again.',
  CONFLICT_VERSION: 'This was changed by someone else. Reload to see the latest version.',
  PAYMENT_FAILED: 'The payment did not go through. You have not been charged.',
  SERVER_ERROR: 'Something went wrong on our side. Please try again.',
});

/** Codes are the fixed list above, plus any COUPON_* code the pricing function may return. */
export function isKnownCode(code) {
  return KNOWN.has(code) || /^COUPON_[A-Z_]+$/.test(String(code));
}

export class AppError extends Error {
  /**
   * @param {string} code     one of ERROR_CODES (unknown codes become SERVER_ERROR)
   * @param {string} [message]  customer-safe text; defaults to the friendly message for the code
   * @param {unknown} [details] safe extra data, e.g. { available: 2 } or { fields: { email: '...' } }
   */
  constructor(code, message, details) {
    const safeCode = isKnownCode(code) ? code : ERROR_CODES.SERVER_ERROR;
    super(message || DEFAULT_MESSAGES[safeCode] || DEFAULT_MESSAGES.SERVER_ERROR);
    this.name = 'AppError';
    this.code = safeCode;
    this.details = details;
  }

  toJSON() {
    const error = { code: this.code, message: this.message };
    if (this.details !== undefined) error.details = this.details;
    return { error };
  }
}

export function isAppError(value) {
  return value instanceof AppError;
}

/** A cancelled request (AbortController). Callers should usually ignore these. */
export function isAbortError(value) {
  return Boolean(value) && value.name === 'AbortError';
}

/** Map an HTTP status number to an error code. */
export function codeFromHttpStatus(status) {
  if (status === 401) return ERROR_CODES.AUTH_REQUIRED;
  if (status === 403) return ERROR_CODES.FORBIDDEN;
  if (status === 404) return ERROR_CODES.NOT_FOUND;
  if (status === 409) return ERROR_CODES.CONFLICT_VERSION;
  if (status === 400 || status === 422) return ERROR_CODES.VALIDATION_FAILED;
  if (status === 429) return ERROR_CODES.RATE_LIMITED;
  return ERROR_CODES.SERVER_ERROR;
}

const NETWORK_MESSAGE = /failed to fetch|networkerror|load failed|network request failed/i;

/**
 * Turn ANY thrown value into an AppError. Unknown errors become a generic SERVER_ERROR:
 * their original message (which could contain SQL or internals) is deliberately NOT copied.
 * @param {unknown} error
 * @returns {AppError}
 */
export function normalizeError(error) {
  if (error instanceof AppError) return error;
  if (error === null || error === undefined) return new AppError(ERROR_CODES.SERVER_ERROR);
  if (isAbortError(error))
    return new AppError(ERROR_CODES.NETWORK, 'The request was cancelled.', { aborted: true });

  // Wire format { error: { code, message, details } }
  const envelope = typeof error === 'object' ? error.error : undefined;
  if (envelope && typeof envelope === 'object' && typeof envelope.code === 'string') {
    return new AppError(
      envelope.code,
      typeof envelope.message === 'string' ? envelope.message : undefined,
      envelope.details
    );
  }

  if (typeof error === 'object' && Number.isInteger(error.status)) {
    return new AppError(codeFromHttpStatus(error.status));
  }
  if (error instanceof TypeError && NETWORK_MESSAGE.test(error.message)) {
    return new AppError(ERROR_CODES.NETWORK);
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new AppError(ERROR_CODES.NETWORK);
  }
  return new AppError(ERROR_CODES.SERVER_ERROR);
}

/** The text to show a person for any error. */
export function userMessage(error) {
  return normalizeError(error).message;
}
