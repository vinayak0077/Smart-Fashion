// @path: src/services/admin-shipping-service.js
/**
 * adminShippingService (PLAN_P8_shipping 007): shipping zones, rates, PIN codes and the Cash on Delivery charge for the
 * admin (permission shipping.manage, checked by the database). Pages call only this service. The database repeats every
 * rule. No shipping price is calculated here: quote_cart is the only place.
 *   overview()                      -> { zones, rates, cod, pincode_total }
 *   listPincodes(query)             -> { total, rows }   query = { search, zoneId, cod, page, pageSize }
 *   saveZone({ id?, expectedVersion?, form })   -> { id, version, created }
 *   setZoneActive({ id, active, expectedVersion? }) / removeZone(id)
 *   saveRate({ id?, expectedVersion?, form })   -> { id, version, created }   form = text values of the rate form
 *   setRateActive({ id, active, expectedVersion? }) / removeRate(id)
 *   previewPincodes(text)           -> parsePinList() result (no network)
 *   savePincodes({ zoneId, text, defaultState? }) -> { added, updated, skipped, duplicates }
 *   changePincodes({ pincodes, action }) -> { action, changed }
 *   saveCodCharge({ form, expectedVersion? }) -> { value, version, created }
 * Validation failures throw VALIDATION_FAILED with details.errors = { field: message }.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { canonicalState, parsePinList } from '../admin/lib/pincode-model.js';
import { validateCodCharge, validateRate, validateZone } from '../admin/lib/shipping-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PIN_ACTIONS = ['remove', 'cod_on', 'cod_off', 'on', 'off'];

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check the form.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireId(id, what) {
  if (!UUID.test(id || '')) fail({}, `Choose a ${what} first.`);
}

function requireVersion(id, expectedVersion, what) {
  if (id && !Number.isInteger(expectedVersion)) fail({}, `Reload the ${what} before saving it.`);
}

export const adminShippingService = {
  async overview() {
    return getRepos().auth.getAdminShipping();
  },

  async listPincodes(query = {}) {
    const zoneId = query.zoneId && UUID.test(query.zoneId) ? query.zoneId : null;
    return getRepos().auth.listAdminPincodes({
      search: String(query.search || '').trim().slice(0, 80),
      zoneId,
      cod: query.cod,
      page: query.page,
      pageSize: query.pageSize,
    });
  },

  async saveZone({ id = null, expectedVersion = null, form } = {}) {
    if (id) requireId(id, 'zone');
    requireVersion(id, expectedVersion, 'zone');
    const check = validateZone(form);
    if (!check.ok) fail(check.errors);
    return getRepos().auth.saveAdminZone({ id: id || null, expectedVersion: id ? expectedVersion : null, value: check.value });
  },

  async setZoneActive({ id, active, expectedVersion = null } = {}) {
    requireId(id, 'zone');
    if (typeof active !== 'boolean') fail({}, 'Choose on or off.');
    return getRepos().auth.setAdminZoneActive({ id, active, expectedVersion });
  },

  async removeZone(id) {
    requireId(id, 'zone');
    return getRepos().auth.deleteAdminZone(id);
  },

  async saveRate({ id = null, expectedVersion = null, form } = {}) {
    if (id) requireId(id, 'rate');
    requireVersion(id, expectedVersion, 'rate');
    const check = validateRate(form);
    if (!check.ok) fail(check.errors);
    const v = check.value;
    const value = {
      zone_id: v.zone_id,
      method: v.method,
      name: v.label,
      charge_minor: v.charge_minor,
      free_above_minor: v.free_above_minor,
      estimated_min_days: v.min_days,
      estimated_max_days: v.max_days,
      is_active: v.is_active,
    };
    return getRepos().auth.saveAdminRate({ id: id || null, expectedVersion: id ? expectedVersion : null, value });
  },

  async setRateActive({ id, active, expectedVersion = null } = {}) {
    requireId(id, 'rate');
    if (typeof active !== 'boolean') fail({}, 'Choose on or off.');
    return getRepos().auth.setAdminRateActive({ id, active, expectedVersion });
  },

  async removeRate(id) {
    requireId(id, 'rate');
    return getRepos().auth.deleteAdminRate(id);
  },

  previewPincodes(text) {
    return parsePinList(text);
  },

  async savePincodes({ zoneId, text, defaultState = '' } = {}) {
    requireId(zoneId, 'zone');
    const state = String(defaultState || '').trim();
    let stateName = null;
    if (state) {
      stateName = canonicalState(state);
      if (!stateName) fail({ default_state: 'Use the full official state name.' });
    }
    const parsed = parsePinList(text);
    if (parsed.rows.length === 0) fail({ list: 'There are no valid PIN codes to save.' });
    const rows = parsed.rows.map((r) => ({ ...r, state: r.state || stateName || '' }));
    const missing = rows.find((r) => !r.state);
    if (missing) fail({ default_state: `PIN ${missing.pincode} has no state. Choose a state for PIN codes without one.` });
    const result = await getRepos().auth.saveAdminPincodes({ zoneId, rows, defaultState: stateName });
    return { ...result, skipped: parsed.errors.length, duplicates: parsed.duplicates };
  },

  async changePincodes({ pincodes, action } = {}) {
    if (!PIN_ACTIONS.includes(action)) fail({}, 'Choose what to do with the PIN codes.');
    const list = Array.isArray(pincodes) ? pincodes.filter((p) => /^[1-9]\d{5}$/.test(String(p))) : [];
    if (list.length === 0) fail({}, 'Choose at least one PIN code.');
    if (list.length > 1000) fail({}, 'Choose at most 1000 PIN codes at a time.');
    return getRepos().auth.setAdminPincodes({ pincodes: list, action });
  },

  async saveCodCharge({ form, expectedVersion = null } = {}) {
    const check = validateCodCharge(form);
    if (!check.ok) fail(check.errors);
    return getRepos().auth.saveAdminCodCharge({ minor: check.value.cod_charge_minor, expectedVersion });
  },
};

// END OF FILE
