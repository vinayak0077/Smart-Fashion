import { describe, it, expect } from 'vitest';
import {
  AppError,
  ERROR_CODES,
  normalizeError,
  userMessage,
  isKnownCode,
  codeFromHttpStatus,
  isAbortError,
} from '../../src/core/errors.js';

describe('errors', () => {
  it('uses a friendly default message and the standard wire format', () => {
    const e = new AppError('OUT_OF_STOCK');
    expect(e.message).toMatch(/out of stock/i);
    expect(e.toJSON()).toEqual({ error: { code: 'OUT_OF_STOCK', message: e.message } });
    expect(new AppError('NOT_FOUND', 'Nope', { id: 1 }).toJSON().error.details).toEqual({ id: 1 });
  });
  it('turns unknown codes into SERVER_ERROR', () => {
    expect(new AppError('WHATEVER').code).toBe('SERVER_ERROR');
  });
  it('knows every code from PART 3.7 and the COUPON_* family', () => {
    for (const code of Object.values(ERROR_CODES)) expect(isKnownCode(code)).toBe(true);
    expect(isKnownCode('COUPON_SOMETHING_NEW')).toBe(true);
    expect(isKnownCode('DROP_TABLE')).toBe(false);
  });
  it('passes AppError through unchanged', () => {
    const e = new AppError('FORBIDDEN');
    expect(normalizeError(e)).toBe(e);
  });
  it('reads the { error: { code, message, details } } envelope', () => {
    const e = normalizeError({
      error: { code: 'COUPON_EXPIRED', message: 'Gone', details: { a: 1 } },
    });
    expect(e.code).toBe('COUPON_EXPIRED');
    expect(e.message).toBe('Gone');
    expect(e.details).toEqual({ a: 1 });
  });
  it('maps HTTP statuses', () => {
    expect(codeFromHttpStatus(401)).toBe('AUTH_REQUIRED');
    expect(codeFromHttpStatus(403)).toBe('FORBIDDEN');
    expect(codeFromHttpStatus(404)).toBe('NOT_FOUND');
    expect(codeFromHttpStatus(429)).toBe('RATE_LIMITED');
    expect(codeFromHttpStatus(500)).toBe('SERVER_ERROR');
    expect(normalizeError({ status: 429 }).code).toBe('RATE_LIMITED');
  });
  it('detects network failures', () => {
    expect(normalizeError(new TypeError('Failed to fetch')).code).toBe('NETWORK');
  });
  it('NEVER leaks internal error text (SQL, stack) to the screen', () => {
    const leaky = new Error(
      'relation "orders" does not exist: SELECT * FROM orders WHERE secret=1'
    );
    const e = normalizeError(leaky);
    expect(e.code).toBe('SERVER_ERROR');
    expect(e.message).not.toMatch(/SELECT|relation|orders/i);
    expect(JSON.stringify(e.toJSON())).not.toMatch(/stack/i);
    expect(userMessage(leaky)).toBe(e.message);
  });
  it('handles null/undefined and aborted requests', () => {
    expect(normalizeError(null).code).toBe('SERVER_ERROR');
    const abort = Object.assign(new Error('x'), { name: 'AbortError' });
    expect(isAbortError(abort)).toBe(true);
    expect(normalizeError(abort).details).toEqual({ aborted: true });
  });
});
