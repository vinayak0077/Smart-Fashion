// @path: src/services/admin-inventory-service.js
/**
 * adminInventoryService (PLAN_P8-C 007): stock for the admin (permissions inventory.view / inventory.manage, checked by the database).
 * Pages call only this service. The database repeats every rule (never below the reserved units, a reason on every change).
 *   list(query)                -> { total, counts: { all, low, out }, rows }   one row per size; query = { search, filter: 'all'|'low'|'out',
 *                                 sort: { field, direction }, page, pageSize }; rows carry status 'out' | 'low' | 'ok'
 *   history(variantId, opts)   -> { variant, total, rows }                      adjustment history of one size, newest first
 *   adjust(input)              -> { variant_id, on_hand, reserved, available, delta, movement_id }
 *                                 input = { variantId, mode: 'add'|'remove'|'set', quantity, reason, note?, expectedOnHand? }
 *                                 throws VALIDATION_FAILED with details.errors = { quantity, reason, note }; CONFLICT_VERSION when the stock
 *                                 changed after the page loaded
 *   setThreshold(variantId, n) -> { variant_id, low_stock_threshold }           0 turns the low-stock warning off
 *   stockouts(opts)            -> [{ product_id, product_name, product_slug, stockouts, variants_affected, last_stockout_at, out_now }]
 *   exportRows(query)          -> rows (at most 5000) for the report; the page turns them into CSV text
 * Reason keys: restock, correction, damaged, lost, other ("other" needs a note). The database maps them to the ledger reasons.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MODES = ['add', 'remove', 'set'];
const REASONS = ['restock', 'correction', 'damaged', 'lost', 'other'];
const FILTERS = ['all', 'low', 'out'];
const MAX_QUANTITY = 1000000;
const MAX_THRESHOLD = 10000;
const NOTE_MAX = 300;

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireVariant(id) {
  if (!UUID.test(id || '')) fail({}, 'Choose a size first.');
}

/** @returns {number|null} the whole number, or null when the text is not a whole number */
function wholeNumber(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,9}$/.test(text)) return null;
  return Number(text);
}

function cleanQuery(query = {}) {
  return {
    ...query,
    search: sanitizeSearch(query.search || ''),
    filter: FILTERS.includes(query.filter) ? query.filter : 'all',
  };
}

export const adminInventoryService = {
  async list(query = {}) {
    return getRepos().auth.listAdminInventory(cleanQuery(query));
  },

  async history(variantId, opts = {}) {
    requireVariant(variantId);
    return getRepos().auth.getAdminInventoryHistory(variantId, opts);
  },

  async adjust(input = {}) {
    requireVariant(input.variantId);
    const errors = {};
    if (!MODES.includes(input.mode)) errors.mode = 'Choose add, remove or set.';
    const quantity = wholeNumber(input.quantity);
    if (quantity === null || quantity > MAX_QUANTITY) errors.quantity = 'Enter a whole number of 0 or more.';
    else if (input.mode !== 'set' && quantity < 1) errors.quantity = 'Enter at least 1 unit.';
    if (!REASONS.includes(input.reason)) errors.reason = 'Choose a reason.';
    const note = String(input.note ?? '').trim();
    if (note.length > NOTE_MAX) errors.note = `The note can have at most ${NOTE_MAX} characters.`;
    else if (input.reason === 'other' && note.length < 3) errors.note = 'Add a short note when the reason is "other".';
    if (Object.keys(errors).length) fail(errors);

    const expected = input.expectedOnHand === undefined || input.expectedOnHand === null ? null : wholeNumber(input.expectedOnHand);
    return getRepos().auth.adjustAdminInventory({
      variantId: input.variantId,
      mode: input.mode,
      quantity,
      reason: input.reason,
      note: note || null,
      expectedOnHand: expected,
    });
  },

  async setThreshold(variantId, threshold) {
    requireVariant(variantId);
    const n = wholeNumber(threshold);
    if (n === null || n > MAX_THRESHOLD) fail({ threshold: 'Enter a whole number from 0 to 10000 (0 turns the warning off).' });
    return getRepos().auth.setAdminInventoryThreshold(variantId, n);
  },

  async stockouts(opts = {}) {
    return getRepos().auth.listAdminInventoryStockouts(opts);
  },

  async exportRows(query = {}) {
    return getRepos().auth.exportAdminInventory(cleanQuery(query));
  },
};

// END OF FILE
