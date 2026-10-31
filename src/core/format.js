/**
 * format.js  -  dates and order numbers (decision D05).
 * Timestamps are stored in UTC and ALWAYS shown in Asia/Kolkata.
 */
export const DISPLAY_TIME_ZONE = 'Asia/Kolkata';
const LOCALE = 'en-IN';

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: DISPLAY_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: DISPLAY_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: DISPLAY_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
const relativeFormat = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });

/** Accepts a Date, an ISO string or a millisecond number. Returns a Date or null if invalid. */
export function toDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * @param {Date|string|number} value
 * @param {'date'|'time'|'datetime'} [style]
 * @returns {string} e.g. "12 Mar 2026", "4:30 pm", "12 Mar 2026, 4:30 pm" ("" if invalid)
 */
export function formatDate(value, style = 'date') {
  const date = toDate(value);
  if (!date) return '';
  const formatter =
    style === 'time' ? timeFormat : style === 'datetime' ? dateTimeFormat : dateFormat;
  return formatter.format(date);
}

const UNITS = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

/**
 * "just now", "5 minutes ago", "yesterday", "3 days ago"; older than 30 days shows the date.
 * @param {Date|string|number} value
 * @param {Date} [now]
 */
export function formatRelative(value, now = new Date()) {
  const date = toDate(value);
  if (!date) return '';
  const diff = date.getTime() - now.getTime();
  const abs = Math.abs(diff);
  if (abs < 45_000) return 'just now';
  if (abs > 30 * 86_400_000) return formatDate(date);
  for (const [unit, size] of UNITS) {
    if (abs >= size) return relativeFormat.format(Math.round(diff / size), unit);
  }
  return relativeFormat.format(Math.round(diff / 60_000), 'minute');
}

/**
 * Order numbers are created by the DATABASE (Phase 1). The browser only tidies them up:
 * trims spaces and upper-cases, so "  sf-1001 " and "SF-1001" are the same.
 * Returns "" when the text could not be an order number.
 */
export function formatOrderNumber(value) {
  const text = String(value ?? '')
    .trim()
    .toUpperCase();
  return /^[A-Z0-9][A-Z0-9-]{2,31}$/.test(text) ? text : '';
}
