// Server-side input checks (PART 3.7: the server validates everything again; the browser checks are only a convenience).
// Every parse* function either returns clean data or throws AppError('VALIDATION_FAILED', text, { field }).
// Pure code, unit-tested in tests/unit/edge-shared.test.js.

import { AppError } from './errors.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

export type Address = {
  full_name: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
};

export type CartItem = { variant_id: string; quantity: number };

function fail(field: string, text: string): never {
  throw new AppError('VALIDATION_FAILED', text, { field });
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

export function isEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

/** Indian mobile number as 10 digits, or null. Accepts +91, 91 and 0 prefixes, spaces, dashes and brackets. */
export function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let digits = value.replace(/[\s\-()]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9][0-9]{9}$/.test(digits) ? digits : null;
}

export function isPin(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9][0-9]{5}$/.test(value);
}

/** The body must be a plain JSON object (not an array, not null). */
export function asObject(value: unknown, field = 'body'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(field, 'Expected an object.');
  return value as Record<string, unknown>;
}

/** Trimmed text without control characters. Required unless opts.optional. */
export function parseText(value: unknown, field: string, opts: { min?: number; max?: number; optional?: boolean } = {}): string | null {
  const { min = 1, max = 200, optional = false } = opts;
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    fail(field, `${field} is required.`);
  }
  if (typeof value !== 'string') fail(field, `${field} must be text.`);
  const text = (value as string).replace(CONTROL_CHARS, '').trim();
  if (text.length === 0 && optional) return null;
  if (text.length < min) fail(field, `${field} is required.`);
  if (text.length > max) fail(field, `${field} is too long.`);
  return text;
}

export function parseUuid(value: unknown, field: string): string {
  if (!isUuid(value)) fail(field, `${field} is not valid.`);
  return (value as string).toLowerCase();
}

export function parseEmail(value: unknown, field = 'email'): string {
  const text = typeof value === 'string' ? value.trim() : value;
  if (!isEmail(text)) fail(field, 'Please enter a valid email address.');
  return (text as string).toLowerCase();
}

export function parsePhone(value: unknown, field = 'phone'): string {
  const phone = normalizePhone(value);
  if (!phone) fail(field, 'Please enter a valid 10-digit mobile number.');
  return phone as string;
}

export function parsePin(value: unknown, field = 'pincode'): string {
  const text = typeof value === 'string' ? value.trim() : value;
  if (!isPin(text)) fail(field, 'Please enter a valid 6-digit PIN code.');
  return text as string;
}

/** Cart lines: 1 to 50 lines, quantity 1 to 99. The same variant twice is merged. Prices in the input are ignored. */
export function parseItems(value: unknown, field = 'items'): CartItem[] {
  if (!Array.isArray(value) || value.length === 0) fail(field, 'Your cart is empty.');
  if ((value as unknown[]).length > 50) fail(field, 'Too many items in the cart.');
  const merged = new Map<string, number>();
  for (const line of value as unknown[]) {
    const row = asObject(line, field);
    const id = parseUuid(row.variant_id, 'variant_id');
    const q = row.quantity;
    if (typeof q !== 'number' || !Number.isInteger(q) || q < 1 || q > 99) fail('quantity', 'Quantity must be a whole number from 1 to 99.');
    const total = (merged.get(id) || 0) + (q as number);
    if (total > 99) fail('quantity', 'Quantity must be a whole number from 1 to 99.');
    merged.set(id, total);
  }
  return [...merged.entries()].map(([variant_id, quantity]) => ({ variant_id, quantity }));
}

/** A delivery address. Only these keys are kept; anything else the browser sent is dropped. */
export function parseAddress(value: unknown, field = 'address'): Address {
  const a = asObject(value, field);
  return {
    full_name: parseText(a.full_name, 'full_name', { max: 100 }) as string,
    phone: parsePhone(a.phone),
    line1: parseText(a.line1, 'line1', { max: 200 }) as string,
    line2: parseText(a.line2, 'line2', { max: 200, optional: true }),
    landmark: parseText(a.landmark, 'landmark', { max: 100, optional: true }),
    city: parseText(a.city, 'city', { max: 100 }) as string,
    state: parseText(a.state, 'state', { max: 60 }) as string,
    pincode: parsePin(a.pincode),
  };
}

/** Coupon code or null. Same shape as the coupons table: letters, digits, _ and -, 3 to 40 characters. */
export function parseCoupon(value: unknown, field = 'coupon_code'): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') fail(field, 'Coupon code is not valid.');
  const text = (value as string).trim();
  if (text === '') return null;
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(text)) fail(field, 'Coupon code is not valid.');
  return text;
}

export function parseShippingMethod(value: unknown): 'standard' | 'express' {
  if (value === undefined || value === null || value === '') return 'standard';
  if (value !== 'standard' && value !== 'express') fail('shipping_method', 'Unknown shipping method.');
  return value as 'standard' | 'express';
}

export function parsePaymentMethod(value: unknown): 'online' | 'cod' {
  if (value !== 'online' && value !== 'cod') fail('payment_method', 'Please choose a payment method.');
  return value as 'online' | 'cod';
}

/** Whole paise (integer >= 0) or null when not given. */
export function parseOptionalMinor(value: unknown, field: string): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) fail(field, `${field} is not valid.`);
  return value as number;
}

/** Order number as shown to customers, e.g. SF-100001. Upper-cased. */
export function parseOrderNumber(value: unknown, field = 'order_number'): string {
  const text = typeof value === 'string' ? value.trim().toUpperCase() : value;
  if (typeof text !== 'string' || !/^[A-Z0-9-]{3,32}$/.test(text)) fail(field, 'Please enter a valid order number.');
  return text as string;
}

/** Guest access token (43 URL-safe characters) or null. */
export function parseAccessToken(value: unknown, field = 'access_token'): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) fail(field, 'This link is not valid.');
  return value as string;
}

/** Razorpay ids look like order_Abc123... / pay_Abc123... */
export function parseRazorpayId(value: unknown, prefix: 'order' | 'pay', field: string): string {
  const re = new RegExp(`^${prefix}_[A-Za-z0-9]{8,32}$`);
  if (typeof value !== 'string' || !re.test(value)) fail(field, `${field} is not valid.`);
  return value as string;
}

// END OF FILE
