// @path: src/admin/lib/pincode-model.js
// Pure helpers for serviceable PIN codes: check one PIN, read a pasted list, summarise it.

export const MAX_PIN_ROWS = 5000;
export const MAX_CITY_LENGTH = 60;

export const INDIAN_STATES = Object.freeze([
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh',
  'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand',
  'West Bengal'
]);

const STATE_BY_LOWER = new Map(INDIAN_STATES.map((s) => [s.toLowerCase(), s]));

/** "560 001" -> "560001"; null when it is not a 6-digit PIN (first digit 1-9). */
export function normalisePin(value) {
  const s = String(value ?? '').replace(/\s+/g, '');
  return /^[1-9]\d{5}$/.test(s) ? s : null;
}

/** Any spelling of a state -> the exact official name, or null. */
export function canonicalState(value) {
  const s = String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/ & /g, ' and ');
  return STATE_BY_LOWER.get(s) ?? null;
}

/** Text or array of states -> { states: official names (no repeats), unknown: names not recognised }. */
export function parseStateList(input) {
  const items = Array.isArray(input) ? input : String(input ?? '').split(/[,;\n]+/);
  const states = [];
  const unknown = [];
  items.forEach((raw) => {
    const t = String(raw ?? '').trim();
    if (!t) return;
    const c = canonicalState(t);
    if (!c) unknown.push(t);
    else if (!states.includes(c)) states.push(c);
  });
  return { states, unknown };
}

/** yes/no words -> true/false, or null when not understood. */
export function parseYesNo(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (['yes', 'y', 'true', '1', 'cod'].includes(s)) return true;
  if (['no', 'n', 'false', '0'].includes(s)) return false;
  return null;
}

/**
 * Read a pasted list. One PIN per line, or several PINs on a line, or
 * "PIN, city, state, cod(yes/no)" per line. Never throws.
 * Returns { rows, errors: [{ line, text, reason }], duplicates, total }.
 */
export function parsePinList(text, { maxRows = MAX_PIN_ROWS } = {}) {
  const rows = [];
  const errors = [];
  const seen = new Set();
  let duplicates = 0;
  let total = 0;
  const lines = String(text ?? '').split(/\r?\n/);

  const add = (row, line, raw) => {
    total += 1;
    if (seen.has(row.pincode)) {
      duplicates += 1;
      return;
    }
    if (rows.length >= maxRows) {
      errors.push({ line, text: raw, reason: `Only ${maxRows} PIN codes can be added at once.` });
      return;
    }
    seen.add(row.pincode);
    rows.push(row);
  };

  lines.forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (/^pin(code)?\b/i.test(trimmed) && !/\d{6}/.test(trimmed)) return; // header row

    const tokens = trimmed.split(/[,\t;]+/).map((t) => t.trim());
    const flat = tokens.flatMap((t) => t.split(/\s+/)).filter(Boolean);

    if (flat.length > 1 && flat.every((t) => normalisePin(t))) {
      flat.forEach((t) => add({ pincode: normalisePin(t), city: '', state: '', cod_available: true }, line, raw));
      return;
    }

    const pin = normalisePin(tokens[0]);
    if (!pin) {
      errors.push({ line, text: raw, reason: 'PIN must be 6 digits and cannot start with 0.' });
      return;
    }
    const city = (tokens[1] ?? '').replace(/\s+/g, ' ');
    if (city.length > MAX_CITY_LENGTH) {
      errors.push({ line, text: raw, reason: `City is longer than ${MAX_CITY_LENGTH} characters.` });
      return;
    }
    let state = '';
    if ((tokens[2] ?? '') !== '') {
      state = canonicalState(tokens[2]);
      if (!state) {
        errors.push({ line, text: raw, reason: `Unknown state "${tokens[2]}". Use the full state name.` });
        return;
      }
    }
    let cod = true;
    if ((tokens[3] ?? '') !== '') {
      cod = parseYesNo(tokens[3]);
      if (cod === null) {
        errors.push({ line, text: raw, reason: 'Cash on Delivery must be yes or no.' });
        return;
      }
    }
    add({ pincode: pin, city, state, cod_available: cod }, line, raw);
  });

  return { rows, errors, duplicates, total };
}

/** Counts for the summary line above the PIN list. */
export function summarisePins(rows = []) {
  const states = new Set();
  let cod = 0;
  rows.forEach((r) => {
    if (r.state) states.add(r.state);
    if (r.cod_available) cod += 1;
  });
  return { count: rows.length, cod, noCod: rows.length - cod, states: [...states].sort() };
}
// END OF FILE
