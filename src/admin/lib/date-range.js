// @path: src/admin/lib/date-range.js
/**
 * date-range.js (PLAN_P7 003): date-range presets for admin reports and the dashboard (PART 7 section 1).
 * Dates are calendar days in Asia/Kolkata (UTC+5:30, no daylight saving), written YYYY-MM-DD, both ends INCLUSIVE.
 * Pure: pass `now` in tests.
 */
export const IST_OFFSET_MINUTES = 330;
export const MAX_RANGE_DAYS = 366;
export const PRESETS = ['today', 'last_7_days', 'last_30_days', 'this_month', 'last_month', 'custom'];

const DAY_MS = 86400000;

/** Today's calendar day in India as a UTC-midnight timestamp. */
function istDayStart(now) {
  const shifted = new Date(now.getTime() + IST_OFFSET_MINUTES * 60000);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
}

function iso(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function parse(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(ms) || iso(ms) !== day ? null : ms;
}

/** @returns {{ from: string, to: string } | null} null for 'custom' and unknown presets */
export function resolvePreset(preset, now = new Date()) {
  const today = istDayStart(now);
  const t = new Date(today);
  switch (preset) {
    case 'today':
      return { from: iso(today), to: iso(today) };
    case 'last_7_days':
      return { from: iso(today - 6 * DAY_MS), to: iso(today) };
    case 'last_30_days':
      return { from: iso(today - 29 * DAY_MS), to: iso(today) };
    case 'this_month':
      return { from: iso(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1)), to: iso(today) };
    case 'last_month':
      return {
        from: iso(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1)),
        to: iso(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0)),
      };
    default:
      return null;
  }
}

/** Whole days covered, both ends included. */
export function dayCount(range) {
  const a = parse(range?.from);
  const b = parse(range?.to);
  return a === null || b === null ? 0 : Math.round((b - a) / DAY_MS) + 1;
}

/** The period of the same length that ends the day before `range` starts (for "compared with"). */
export function previousPeriod(range) {
  const a = parse(range?.from);
  const days = dayCount(range);
  if (a === null || days < 1) return null;
  return { from: iso(a - days * DAY_MS), to: iso(a - DAY_MS) };
}

/** @returns {{ ok: true, range: { from: string, to: string } } | { ok: false, error: string }} */
export function validateCustomRange(from, to, now = new Date()) {
  const a = parse(from);
  const b = parse(to);
  if (a === null || b === null) return { ok: false, error: 'Choose a start and an end date.' };
  if (b < a) return { ok: false, error: 'The end date must not be before the start date.' };
  if (b > istDayStart(now)) return { ok: false, error: 'The end date cannot be in the future.' };
  if (Math.round((b - a) / DAY_MS) + 1 > MAX_RANGE_DAYS) return { ok: false, error: `Choose at most ${MAX_RANGE_DAYS} days.` };
  return { ok: true, range: { from, to } };
}

// END OF FILE
