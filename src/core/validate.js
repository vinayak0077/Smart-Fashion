/**
 * validate.js  -  input checks for forms (PART 3.10).
 * This is a CONVENIENCE layer so people see mistakes immediately. The server validates
 * everything again (decision D25). Never rely on this for security.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === '';
}

export function isEmail(value) {
  const text = String(value ?? '').trim();
  if (text.length > 254 || !EMAIL_PATTERN.test(text)) return false;
  return text.split('@')[0].length <= 64;
}

/**
 * Normalise an Indian mobile number to 10 digits, or return null.
 * Accepts: 9876543210, 098765 43210, 91 98765 43210, +91-98765-43210
 */
export function normalizeIndianPhone(value) {
  let digits = String(value ?? '')
    .replace(/[\s\-().]/g, '')
    .replace(/^\+/, '');
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export function isIndianPhone(value) {
  return normalizeIndianPhone(value) !== null;
}

/** Indian PIN code: exactly 6 digits, first digit 1-9 (decision D06). */
export function isPin(value) {
  return /^[1-9]\d{5}$/.test(String(value ?? '').trim());
}

const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'qwertyuiop',
  'iloveyou1',
  'admin123',
  'welcome1',
  'abc12345',
  'letmein123',
]);
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72; // the password hashing used by Supabase Auth ignores/rejects more

/**
 * Check a password and score it for a strength meter.
 * Rules: at least 8 characters, at most 72 bytes, at least one letter and one number, not a
 * very common password. (Phase 1 must set the same minimum in Supabase Auth settings.)
 * @returns {{ ok: boolean, score: 0|1|2|3|4, issues: Array<'too_short'|'too_long'|'needs_letter'|'needs_number'|'too_common'> }}
 */
export function passwordStrength(password) {
  const text = String(password ?? '');
  const issues = [];
  if (text.length < PASSWORD_MIN_LENGTH) issues.push('too_short');
  if (new TextEncoder().encode(text).length > PASSWORD_MAX_BYTES) issues.push('too_long');
  if (!/[A-Za-z]/.test(text)) issues.push('needs_letter');
  if (!/\d/.test(text)) issues.push('needs_number');
  if (COMMON_PASSWORDS.has(text.toLowerCase())) issues.push('too_common');

  const ok = issues.length === 0;
  let score = 0;
  if (ok) {
    score = 1;
    if (text.length >= 12) score += 1;
    if (/[a-z]/.test(text) && /[A-Z]/.test(text)) score += 1;
    if (/[^A-Za-z0-9]/.test(text)) score += 1;
  }
  return { ok, score: /** @type {0|1|2|3|4} */ (Math.min(score, 4)), issues };
}

export function minLength(value, min) {
  return String(value ?? '').trim().length >= min;
}

export function maxLength(value, max) {
  return String(value ?? '').trim().length <= max;
}

/**
 * Rule factories for validateFields(). Each rule returns an error message, or null when fine.
 * Rules other than `required` ignore empty values, so optional fields work.
 */
export const rules = {
  required:
    (message = 'This field is required.') =>
    (v) =>
      isBlank(v) ? message : null,
  email:
    (message = 'Enter a valid email address.') =>
    (v) =>
      isBlank(v) || isEmail(v) ? null : message,
  phone:
    (message = 'Enter a valid 10-digit Indian mobile number.') =>
    (v) =>
      isBlank(v) || isIndianPhone(v) ? null : message,
  pin:
    (message = 'Enter a valid 6-digit PIN code.') =>
    (v) =>
      isBlank(v) || isPin(v) ? null : message,
  minLength:
    (min, message = `Enter at least ${min} characters.`) =>
    (v) =>
      isBlank(v) || minLength(v, min) ? null : message,
  maxLength:
    (max, message = `Enter no more than ${max} characters.`) =>
    (v) =>
      maxLength(v, max) ? null : message,
  password:
    (message = 'Use at least 8 characters with a letter and a number.') =>
    (v) =>
      isBlank(v) || passwordStrength(v).ok ? null : message,
};

/**
 * Run rules over a set of values.
 *   validateFields({ email: [rules.required(), rules.email()] }, { email: 'x' })
 *   -> { valid: false, errors: { email: 'Enter a valid email address.' } }
 * Only the first failing rule per field is reported.
 */
export function validateFields(schema, values) {
  const errors = {};
  for (const [field, fieldRules] of Object.entries(schema)) {
    for (const rule of fieldRules) {
      const message = rule(values[field]);
      if (message) {
        errors[field] = message;
        break;
      }
    }
  }
  return { valid: Object.keys(errors).length === 0, errors };
}
