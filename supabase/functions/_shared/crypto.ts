// Small crypto helpers built on the Web Crypto API (works in Supabase Edge Functions and in Node 20+).
// Used for: hashing guest access tokens, checking Razorpay signatures, building rate-limit keys.
// Pure code, unit-tested in tests/unit/edge-shared.test.js.

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

/** SHA-256 of a text, as lowercase hex (64 characters). */
export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

/** HMAC-SHA256 of a message with a secret key, as lowercase hex. This is what Razorpay signatures use. */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

/**
 * Compares two strings without stopping at the first difference, so timing cannot reveal how much matched.
 * Different lengths are always "not equal".
 */
export function timingSafeEqual(a: string, b: string): boolean {
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < length; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** A random, URL-safe token (base64url). 32 bytes gives 43 characters and 256 bits of randomness. */
export function randomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** True when the value looks like a token made by randomToken(32). Cheap check before touching the database. */
export function isTokenShape(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** The database stores only this hash of a guest access token, never the token. */
export async function hashToken(token: string): Promise<string> {
  return sha256Hex(token);
}

// END OF FILE
