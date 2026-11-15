// @path: src/admin/lib/shipping-model.js
// Pure helpers for the Shipping admin page: money text, zone and rate form checks, plain-words wording.
// No prices are calculated here: quote_cart (database) stays the only place that works out shipping.
import { parseStateList } from './pincode-model.js';

export const MAX_CHARGE_MINOR = 1_000_000; // Rs 10,000 in paise
export const MAX_THRESHOLD_MINOR = 100_000_000; // Rs 10,00,000 in paise
export const MAX_DAYS = 60;
export const RATE_METHODS = Object.freeze(['standard', 'express']); // the only two the database allows
export const SUGGESTED_METHODS = RATE_METHODS;
export const MAX_ZONE_STATES = 40;
export const LIMITS = Object.freeze({ zoneName: 80, label: 60 });

/** "49", "1,299.50", "Rs 49", "₹49" -> paise (integer) or null when it is not a valid amount. */
export function parseRupees(input) {
  if (input === null || input === undefined) return null;
  const s = String(input)
    .trim()
    .replace(/^(?:₹|rs\.?|inr)\s*/i, '')
    .replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const minor = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return Number.isSafeInteger(minor) ? minor : null;
}

/** 4900 -> "49", 4950 -> "49.50", bad input -> "". */
export function minorToRupees(minor) {
  if (!Number.isInteger(minor) || minor < 0) return '';
  const whole = Math.floor(minor / 100);
  const frac = minor % 100;
  return frac ? `${whole}.${String(frac).padStart(2, '0')}` : String(whole);
}

function groupIndian(n) {
  const s = String(n);
  if (s.length <= 3) return s;
  return `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${s.slice(-3)}`;
}

/** 129900 -> "₹1,299", 4950 -> "₹49.50". */
export function formatRupees(minor) {
  if (!Number.isInteger(minor) || minor < 0) return '';
  const whole = Math.floor(minor / 100);
  const frac = minor % 100;
  return `₹${groupIndian(whole)}${frac ? `.${String(frac).padStart(2, '0')}` : ''}`;
}

/** (3, 5) -> "3-5 days", (2, 2) -> "2 days", (0, 0) -> "Same day". */
export function formatDays(min, max) {
  if (!Number.isInteger(min) || !Number.isInteger(max)) return '';
  if (max === 0) return 'Same day';
  if (min === max) return `${max} ${max === 1 ? 'day' : 'days'}`;
  return `${min}-${max} days`;
}

function wholeNumber(value) {
  const s = String(value ?? '').trim();
  return /^\d{1,3}$/.test(s) ? Number(s) : null;
}

function titleCase(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

/** Zone form -> { ok, errors, value: { name, states, is_default, is_active } }. */
export function validateZone(form = {}) {
  const errors = {};
  const name = String(form.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2) errors.name = 'Enter a zone name (at least 2 letters).';
  else if (name.length > LIMITS.zoneName) errors.name = `Keep the zone name under ${LIMITS.zoneName} characters.`;

  const isDefault = form.is_default === true;
  const isActive = form.is_active !== false;
  const { states, unknown } = parseStateList(form.states);
  if (unknown.length) errors.states = `Unknown state: ${unknown.join(', ')}. Use the full official name.`;
  else if (states.length === 0 && !isDefault) errors.states = 'Choose at least one state.';
  else if (states.length > MAX_ZONE_STATES) errors.states = 'Too many states in one zone.';
  if (isDefault && !isActive) errors.is_active = 'The default zone must stay switched on.';

  const value = { name, states, is_default: isDefault, is_active: isActive };
  return { ok: Object.keys(errors).length === 0, errors, value };
}

/** Rate form -> { ok, errors, value } (value uses paise and database-style names). */
export function validateRate(form = {}) {
  const errors = {};

  const zoneId = String(form.zone_id ?? '').trim();
  if (!zoneId) errors.zone_id = 'Choose a zone.';

  const method = String(form.method ?? '').trim().toLowerCase();
  if (!RATE_METHODS.includes(method)) errors.method = 'Choose standard or express delivery.';

  const label = String(form.label ?? '').trim().replace(/\s+/g, ' ');
  if (label.length > LIMITS.label) errors.label = `Keep the label under ${LIMITS.label} characters.`;

  const charge = parseRupees(form.charge);
  if (charge === null) errors.charge = 'Enter the delivery charge in rupees, for example 49 (0 means free).';
  else if (charge > MAX_CHARGE_MINOR) errors.charge = 'The charge is too high (limit ₹10,000).';

  let freeAbove = null;
  const freeText = String(form.free_above ?? '').trim();
  if (freeText !== '') {
    freeAbove = parseRupees(freeText);
    if (freeAbove === null || freeAbove <= 0) {
      errors.free_above = 'Enter an amount above 0, or leave it empty for no free-delivery level.';
      freeAbove = null;
    } else if (freeAbove > MAX_THRESHOLD_MINOR) {
      errors.free_above = 'The free-delivery level is too high.';
      freeAbove = null;
    }
  }

  const minDays = wholeNumber(form.min_days);
  const maxDays = wholeNumber(form.max_days);
  if (minDays === null || minDays > MAX_DAYS) errors.min_days = `Enter whole days from 0 to ${MAX_DAYS}.`;
  if (maxDays === null || maxDays > MAX_DAYS) errors.max_days = `Enter whole days from 0 to ${MAX_DAYS}.`;
  if (!errors.min_days && !errors.max_days && maxDays < minDays) {
    errors.max_days = 'The latest day cannot be before the earliest day.';
  }

  const value = {
    zone_id: zoneId,
    method,
    label: label || titleCase(method),
    charge_minor: charge ?? 0,
    free_above_minor: freeAbove,
    min_days: minDays ?? 0,
    max_days: maxDays ?? 0,
    is_active: form.is_active !== false
  };
  return { ok: Object.keys(errors).length === 0, errors, value };
}

/** Cash on Delivery charge form -> { ok, errors, value: { cod_charge_minor } }. */
export function validateCodCharge(form = {}) {
  const errors = {};
  const minor = parseRupees(form.cod_charge);
  if (minor === null) errors.cod_charge = 'Enter the extra Cash on Delivery charge in rupees (0 for none).';
  else if (minor > MAX_CHARGE_MINOR) errors.cod_charge = 'The charge is too high (limit ₹10,000).';
  return { ok: Object.keys(errors).length === 0, errors, value: { cod_charge_minor: minor ?? 0 } };
}

/** One rate in plain words for the admin list. */
export function describeRate(rate = {}) {
  const label = rate.label || titleCase(rate.method || '');
  const charge = rate.charge_minor > 0 ? formatRupees(rate.charge_minor) : 'Free';
  const parts = [`${label}: ${charge}`];
  if (rate.free_above_minor > 0 && rate.charge_minor > 0) {
    parts.push(`free for goods of ${formatRupees(rate.free_above_minor)} or more`);
  }
  const days = formatDays(rate.min_days, rate.max_days);
  if (days) parts.push(`delivered in ${days}`);
  if (rate.is_active === false) parts.push('switched off');
  return parts.join(', ');
}

/** Rates in a steady order: zone name, then standard before express before other methods, then charge. */
export function sortRates(rates = [], zoneNameOf = () => '') {
  const rank = (m) => {
    const i = SUGGESTED_METHODS.indexOf(m);
    return i === -1 ? SUGGESTED_METHODS.length : i;
  };
  return [...rates].sort(
    (a, b) =>
      String(zoneNameOf(a.zone_id)).localeCompare(String(zoneNameOf(b.zone_id))) ||
      rank(a.method) - rank(b.method) ||
      String(a.method).localeCompare(String(b.method)) ||
      (a.charge_minor ?? 0) - (b.charge_minor ?? 0)
  );
}
// END OF FILE
