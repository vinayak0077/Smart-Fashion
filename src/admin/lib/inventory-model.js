// @path: src/admin/lib/inventory-model.js
/**
 * inventory-model.js (PLAN_P8-C 001): stock rules for the admin Inventory screen (PART 7 section 3, D10).
 * Pure. available = on hand - reserved (never below 0 on screen). Stock is counted in whole units.
 * A change is one of: add (stock received), remove (take out), set (a counted number). It always needs a reason, and stock can
 * never go below what is reserved for open orders. The database repeats every rule and writes the history row in the same step.
 * The reason KEYS here are the admin's own; the adapter/migration (Batch 2) maps them to the database movement reasons.
 */
export const MAX_STOCK = 1000000;
export const MAX_THRESHOLD = 10000;
export const NOTE_MAX = 300;
export const MODES = { add: 'Add stock', remove: 'Remove stock', set: 'Set counted stock' };
export const REASONS = {
  restock: 'Stock received',
  correction: 'Stock count correction',
  damaged: 'Damaged',
  lost: 'Lost or stolen',
  other: 'Other (write a note)',
};
/** Reasons that make sense for each kind of change (the form offers only these). */
export const REASONS_FOR = {
  add: ['restock', 'correction', 'other'],
  remove: ['damaged', 'lost', 'correction', 'other'],
  set: ['correction', 'other'],
};
export const STATUS_LABELS = { out: 'Out of stock', low: 'Low stock', ok: 'In stock' };
/** Labels for history rows, including the ones the system writes itself. Unknown reasons are shown as plain words. */
const MOVEMENT_LABELS = { ...REASONS, sale: 'Sale', return: 'Returned by customer', returned: 'Returned by customer', opening: 'Opening stock', adjustment: 'Adjustment' };

const whole = (value) => /^\d{1,9}$/.test(String(value ?? '').trim());

/** What shoppers can buy now. */
export function availableOf(row) {
  const onHand = Number(row?.on_hand) || 0;
  const reserved = Number(row?.reserved) || 0;
  return Math.max(0, onHand - reserved);
}

/** 'out' when nothing can be bought, 'low' at or below the threshold (a threshold of 0 never warns), else 'ok'. */
export function stockStatus(row) {
  const available = availableOf(row);
  const threshold = Number(row?.low_stock_threshold) || 0;
  if (available <= 0) return 'out';
  if (threshold > 0 && available <= threshold) return 'low';
  return 'ok';
}

/** Counts for the summary cards. */
export function summarize(rows = []) {
  const out = { total: rows.length, out: 0, low: 0, ok: 0 };
  for (const row of rows) out[stockStatus(row)] += 1;
  return out;
}

/** The label of a movement reason for the history list. */
export function reasonLabel(reason) {
  const key = String(reason ?? '');
  if (MOVEMENT_LABELS[key]) return MOVEMENT_LABELS[key];
  const words = key.replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Unknown';
}

/**
 * @param {{ mode: 'add'|'remove'|'set', quantity: string|number, reason: string, note?: string }} input
 * @param {{ on_hand: number, reserved?: number }} row the row as shown (its current numbers)
 * @returns {{ ok: boolean, errors: Record<string,string>, value?: { mode: string, delta: number, new_on_hand: number, reason: string, note: string|null } }}
 */
export function validateAdjustment(input = {}, row = {}) {
  const errors = {};
  const onHand = Number(row.on_hand) || 0;
  const reserved = Number(row.reserved) || 0;
  const mode = input.mode;
  if (!MODES[mode]) errors.mode = 'Choose what you want to do.';

  const raw = String(input.quantity ?? '').trim();
  let quantity = null;
  if (raw === '') errors.quantity = mode === 'set' ? 'Enter the counted stock.' : 'Enter how many.';
  else if (!whole(raw)) errors.quantity = 'Use a whole number, 0 or more.';
  else {
    quantity = Number(raw);
    if (quantity > MAX_STOCK) errors.quantity = `Use at most ${MAX_STOCK}.`;
    else if (mode !== 'set' && quantity < 1) errors.quantity = 'Enter 1 or more.';
  }

  const reason = String(input.reason ?? '');
  if (!reason) errors.reason = 'Choose a reason.';
  else if (!REASONS[reason] || (MODES[mode] && !REASONS_FOR[mode].includes(reason))) errors.reason = 'Choose a reason from the list.';
  const note = String(input.note ?? '').trim();
  if (note.length > NOTE_MAX) errors.note = `Use at most ${NOTE_MAX} characters.`;
  else if (reason === 'other' && note === '') errors.note = 'Write a short note for this reason.';

  let newOnHand = null;
  if (!errors.quantity && !errors.mode) {
    newOnHand = mode === 'add' ? onHand + quantity : mode === 'remove' ? onHand - quantity : quantity;
    if (newOnHand > MAX_STOCK) errors.quantity = `Stock cannot be more than ${MAX_STOCK}.`;
    else if (newOnHand < reserved) {
      errors.quantity = reserved > 0
        ? `${reserved} are held for open orders. Stock cannot go below that.`
        : 'Stock cannot go below 0.';
    } else if (newOnHand === onHand) errors.quantity = 'This does not change the stock.';
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, errors, value: { mode, delta: newOnHand - onHand, new_on_hand: newOnHand, reason, note: note || null } };
}

/** @returns {{ ok: boolean, error?: string, value?: number }} the low-stock threshold, a whole number 0 to 10000 */
export function validateThreshold(input) {
  const raw = String(input ?? '').trim();
  if (raw === '') return { ok: false, error: 'Enter a number (0 turns the warning off).' };
  if (!/^\d{1,5}$/.test(raw) || Number(raw) > MAX_THRESHOLD) return { ok: false, error: `Use a whole number from 0 to ${MAX_THRESHOLD}.` };
  return { ok: true, value: Number(raw) };
}

// END OF FILE
