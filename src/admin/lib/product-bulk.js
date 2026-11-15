// @path: src/admin/lib/product-bulk.js
/**
 * product-bulk.js (PLAN_P8-B 007): bulk actions on selected products and their price maths.
 * Pure. Money is whole paise; percentages are typed with up to 2 decimals and handled as basis points, no floats.
 * The page shows planBulk() before anything is sent; the database repeats every rule.
 */
import { MAX_PRICE_MINOR } from './product-model.js';

export const MAX_BULK = 200;
export const BULK_ACTIONS = {
  publish: { label: 'Publish', needsParams: false },
  unpublish: { label: 'Move to draft', needsParams: false },
  archive: { label: 'Archive', needsParams: false },
  restore: { label: 'Restore from archive', needsParams: false },
  change_category: { label: 'Change category', needsParams: true },
  price_percent: { label: 'Raise or lower regular prices by %', needsParams: true },
  discount_percent: { label: 'Put on sale (% off)', needsParams: true },
  clear_discount: { label: 'End sales', needsParams: false },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** "12.5" -> 1250 (basis points); "-10" -> -1000. Null when not a number with at most 2 decimals. */
export function percentToBp(value) {
  const match = /^(-?)(\d{1,3})(?:\.(\d{1,2}))?$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const bp = Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0') || 0);
  return match[1] ? -bp : bp;
}

/** Price after a percent change, rounded to the nearest paisa (half up). */
export function changeByBp(minor, bp) {
  return Math.floor((minor * (10000 + bp) + 5000) / 10000);
}

/** Price after taking `bp` off, rounded to the nearest paisa. */
export function discountedMinor(minor, bp) {
  return changeByBp(minor, -bp);
}

/**
 * @param {string} action key of BULK_ACTIONS
 * @param {object} params category_id | percent | sale_start, sale_end
 * @param {number} count how many products are selected
 * @returns {{ ok: boolean, error?: string, value?: object }}
 */
export function validateBulk(action, params = {}, count = 0) {
  if (!BULK_ACTIONS[action]) return { ok: false, error: 'Choose an action.' };
  if (!Number.isInteger(count) || count < 1) return { ok: false, error: 'Select at least one product.' };
  if (count > MAX_BULK) return { ok: false, error: `Select at most ${MAX_BULK} products at a time.` };
  if (action === 'change_category') {
    if (!UUID.test(params.category_id || '')) return { ok: false, error: 'Choose a category.' };
    return { ok: true, value: { action, category_id: params.category_id } };
  }
  if (action === 'price_percent') {
    const bp = percentToBp(params.percent);
    if (bp === null || bp === 0) return { ok: false, error: 'Enter a percent such as 10 or -5.5.' };
    if (bp < -9000 || bp > 50000) return { ok: false, error: 'Use a change between -90% and +500%.' };
    return { ok: true, value: { action, percent_bp: bp } };
  }
  if (action === 'discount_percent') {
    const bp = percentToBp(params.percent);
    if (bp === null || bp < 100 || bp > 9000) return { ok: false, error: 'Enter a discount between 1% and 90%.' };
    const start = new Date(params.sale_start || '');
    const end = new Date(params.sale_end || '');
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return { ok: false, error: 'Enter when the sale starts and ends.' };
    if (end <= start) return { ok: false, error: 'The sale must end after it starts.' };
    return { ok: true, value: { action, percent_bp: bp, sale_start: start.toISOString(), sale_end: end.toISOString() } };
  }
  return { ok: true, value: { action } };
}

/**
 * Which selected products the action can touch, with a reason for each one it will skip.
 * @param {string} action
 * @param {Array<{ id: string, name?: string, status: string, deleted_at?: string|null, base_price_minor?: number, sale_price_minor?: number|null }>} rows
 * @param {object} [value] the `value` returned by validateBulk
 * @returns {{ apply: Array<{ id: string, name?: string, newBase?: number, newSale?: number }>, skipped: Array<{ id: string, name?: string, reason: string }> }}
 */
export function planBulk(action, rows, value = {}) {
  const apply = [];
  const skipped = [];
  for (const row of rows) {
    const skip = (reason) => skipped.push({ id: row.id, name: row.name, reason });
    if (row.deleted_at) {
      skip('Deleted products cannot be changed.');
      continue;
    }
    if (action === 'publish' && row.status === 'published') skip('Already published.');
    else if (action === 'publish' && row.status === 'archived') skip('Restore it from the archive first.');
    else if (action === 'unpublish' && row.status !== 'published') skip('Not published.');
    else if (action === 'archive' && row.status === 'archived') skip('Already archived.');
    else if (action === 'restore' && row.status !== 'archived') skip('Not archived.');
    else if (action === 'price_percent') {
      const next = changeByBp(row.base_price_minor, value.percent_bp);
      if (next < 1 || next > MAX_PRICE_MINOR) skip('The new price would be out of range.');
      else if (row.sale_price_minor !== null && row.sale_price_minor !== undefined && row.sale_price_minor >= next) skip('Its sale price would be higher than the new price. End the sale first.');
      else apply.push({ id: row.id, name: row.name, newBase: next });
    } else if (action === 'discount_percent') {
      const next = discountedMinor(row.base_price_minor, value.percent_bp);
      if (next < 1 || next >= row.base_price_minor) skip('The sale price would not be lower than the price.');
      else apply.push({ id: row.id, name: row.name, newSale: next });
    } else if (action === 'clear_discount' && (row.sale_price_minor === null || row.sale_price_minor === undefined)) skip('No sale to end.');
    else apply.push({ id: row.id, name: row.name });
  }
  return { apply, skipped };
}

// END OF FILE
