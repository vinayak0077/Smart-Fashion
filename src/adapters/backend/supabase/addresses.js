/**
 * AddressRepository (CONTRACTS section 5) on Supabase. Signed-in users only.
 *
 * Section 2 has one `is_default`; the table has is_default_shipping and is_default_billing. This adapter
 * keeps them equal and exposes the single flag (P2-9). Removing an address is a soft delete (deleted_at),
 * so old orders that point at it stay valid. The database allows only one default per user, so setting a
 * new default clears the old one first.
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { run, currentUserId } from './query.js';

const COLUMNS =
  'id, full_name, phone, line1, line2, landmark, city, state, pincode, label, is_default_shipping, created_at';
const MAX_ADDRESSES = 20;
const TEXT_FIELDS = ['full_name', 'phone', 'line1', 'line2', 'landmark', 'city', 'state', 'label'];

function toAddress(row) {
  return {
    id: row.id,
    full_name: row.full_name,
    phone: row.phone,
    line1: row.line1,
    line2: row.line2 ?? null,
    landmark: row.landmark ?? null,
    city: row.city,
    state: row.state,
    pincode: row.pincode,
    label: row.label ?? null,
    is_default: Boolean(row.is_default_shipping),
  };
}

/** Trims text; empty optional text becomes null. Only known fields are kept. */
function cleanFields(input) {
  const out = {};
  for (const key of TEXT_FIELDS) {
    if (!(key in input)) continue;
    const v = typeof input[key] === 'string' ? input[key].trim() : '';
    out[key] = v === '' ? null : v;
  }
  if ('pincode' in input) out.pincode = typeof input.pincode === 'string' ? input.pincode.trim() : '';
  return out;
}

const REQUIRED = ['full_name', 'phone', 'line1', 'city', 'state', 'pincode'];

/** @returns {import('../../../repositories/types.js').AddressRepository} */
export function createAddressRepository() {
  const client = () => getClient();

  async function readAll(userId, signal) {
    const rows = await run(
      client()
        .from('addresses')
        .select(COLUMNS)
        .eq('user_id', userId)
        .is('deleted_at', null)
        .order('is_default_shipping', { ascending: false })
        .order('created_at', { ascending: false }),
      signal,
    );
    return rows ?? [];
  }

  async function makeDefault(userId, id, signal) {
    // Clear the old default first: the database allows only one.
    await run(
      client()
        .from('addresses')
        .update({ is_default_shipping: false, is_default_billing: false })
        .eq('user_id', userId)
        .is('deleted_at', null)
        .neq('id', id),
      signal,
    );
    await run(
      client().from('addresses').update({ is_default_shipping: true, is_default_billing: true }).eq('id', id).eq('user_id', userId),
      signal,
    );
  }

  return {
    async list(opts = {}) {
      const userId = await currentUserId();
      return (await readAll(userId, opts.signal)).map(toAddress);
    },

    /** The first address a person saves becomes their default. */
    async create(input, opts = {}) {
      const values = cleanFields(input ?? {});
      for (const key of REQUIRED) {
        if (!values[key]) throw new AppError('VALIDATION_FAILED', 'Please fill in all the required address fields.');
      }
      const userId = await currentUserId();
      const existing = await readAll(userId, opts.signal);
      if (existing.length >= MAX_ADDRESSES) throw new AppError('VALIDATION_FAILED', 'You have saved the most addresses allowed.');
      const wantsDefault = Boolean(input?.is_default) || existing.length === 0;
      const row = await run(
        client().from('addresses').insert({ ...values, user_id: userId, country: 'India' }).select(COLUMNS),
        opts.signal,
        'maybe',
      );
      if (!row) throw new AppError('SERVER_ERROR');
      if (wantsDefault) {
        await makeDefault(userId, row.id, opts.signal);
        row.is_default_shipping = true;
      }
      return toAddress(row);
    },

    async update(id, patch, opts = {}) {
      if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
      const values = cleanFields(patch ?? {});
      for (const key of REQUIRED) {
        if (key in values && !values[key]) throw new AppError('VALIDATION_FAILED', 'Please fill in all the required address fields.');
      }
      const userId = await currentUserId();
      if (Object.keys(values).length > 0) {
        const row = await run(
          client().from('addresses').update(values).eq('id', id).eq('user_id', userId).is('deleted_at', null).select('id'),
          opts.signal,
          'maybe',
        );
        if (!row) throw new AppError('NOT_FOUND');
      }
      if (patch?.is_default === true) await makeDefault(userId, id, opts.signal);
      const rows = await readAll(userId, opts.signal);
      const found = rows.find((r) => r.id === id);
      if (!found) throw new AppError('NOT_FOUND');
      return toAddress(found);
    },

    /** Soft delete. If it was the default, the newest remaining address becomes the default. */
    async remove(id, opts = {}) {
      if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
      const userId = await currentUserId();
      const row = await run(
        client()
          .from('addresses')
          .update({ deleted_at: new Date().toISOString(), is_default_shipping: false, is_default_billing: false })
          .eq('id', id)
          .eq('user_id', userId)
          .is('deleted_at', null)
          .select('id'),
        opts.signal,
        'maybe',
      );
      if (!row) throw new AppError('NOT_FOUND');
      const rest = await readAll(userId, opts.signal);
      if (rest.length > 0 && !rest.some((r) => r.is_default_shipping)) await makeDefault(userId, rest[0].id, opts.signal);
    },

    async setDefault(id, opts = {}) {
      if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
      const userId = await currentUserId();
      const rows = await readAll(userId, opts.signal);
      if (!rows.some((r) => r.id === id)) throw new AppError('NOT_FOUND');
      await makeDefault(userId, id, opts.signal);
    },
  };
}

// END OF FILE
