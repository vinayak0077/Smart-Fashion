/**
 * addressService (CONTRACTS section 4). Signed-in customers only. At most 20 addresses (P2-9).
 * Checks every field for a friendly message; the database checks again.
 */
import { AppError } from '../core/errors.js';
import { isBlank, isIndianPhone, isPin, normalizeIndianPhone } from '../core/validate.js';
import { getRepos } from '../repositories/registry.js';

const REQUIRED_TEXT = [
  ['full_name', 'Enter the full name.'],
  ['line1', 'Enter the address line.'],
  ['city', 'Enter the city.'],
  ['state', 'Choose the state.'],
];

function fail(field, message) {
  return new AppError('VALIDATION_FAILED', message, { field });
}

/** Returns a clean copy of the fields present in `input`. With `full`, every required field must be present. */
function clean(input, full) {
  const a = {};
  for (const [field, message] of REQUIRED_TEXT) {
    if (full || field in input) {
      if (isBlank(input[field])) throw fail(field, message);
      a[field] = String(input[field]).trim();
    }
  }
  if (full || 'phone' in input) {
    if (!isIndianPhone(input.phone)) throw fail('phone', 'Enter a valid 10-digit mobile number.');
    a.phone = normalizeIndianPhone(input.phone);
  }
  if (full || 'pincode' in input) {
    if (!isPin(String(input.pincode ?? '').trim())) throw fail('pincode', 'Enter a valid 6-digit PIN code.');
    a.pincode = String(input.pincode).trim();
  }
  for (const field of ['line2', 'landmark']) {
    if (field in input) a[field] = isBlank(input[field]) ? null : String(input[field]).trim();
  }
  if ('is_default' in input) a.is_default = Boolean(input.is_default);
  return a;
}

function checkId(id) {
  if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
}

export const addressService = {
  /** @returns {Promise<import('../repositories/types.js').Address[]>} */
  async list(opts = {}) {
    return getRepos().address.list(opts);
  },

  async create(address, opts = {}) {
    return getRepos().address.create(clean(address ?? {}, true), opts);
  },

  async update(id, patch, opts = {}) {
    checkId(id);
    const fields = clean(patch ?? {}, false);
    if (Object.keys(fields).length === 0) throw new AppError('VALIDATION_FAILED', 'Nothing to change.');
    return getRepos().address.update(id, fields, opts);
  },

  async remove(id, opts = {}) {
    checkId(id);
    await getRepos().address.remove(id, opts);
  },

  async setDefault(id, opts = {}) {
    checkId(id);
    await getRepos().address.setDefault(id, opts);
  },
};

// END OF FILE
