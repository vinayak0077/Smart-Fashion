/**
 * ProfileRepository (CONTRACTS section 5) on Supabase.
 *
 * The browser may change only four profile fields: full_name, phone, avatar_path, marketing_opt_in
 * (CONTRACTS 6b rule 4). The avatar is stored as a PATH in a private bucket, so a short-lived signed
 * link is made here whenever a profile is read (P2-7).
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { callFunction } from './functions.js';
import { run, currentUserId } from './query.js';

const COLUMNS = 'id, full_name, phone, avatar_path, marketing_opt_in';
const AVATAR_BUCKET = 'avatars';
const AVATAR_LINK_SECONDS = 3600;
const AVATAR_MAX_BYTES = 1024 * 1024; // the avatars bucket allows 1 MB (DECISIONS_LOG P1-14)
const AVATAR_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

async function toProfile(row) {
  let avatarUrl = null;
  if (row.avatar_path) {
    try {
      const { data } = await getClient().storage.from(AVATAR_BUCKET).createSignedUrl(row.avatar_path, AVATAR_LINK_SECONDS);
      avatarUrl = data?.signedUrl ?? null;
    } catch {
      avatarUrl = null; // a missing picture must never break the account page
    }
  }
  return {
    id: row.id,
    full_name: row.full_name ?? '',
    phone: row.phone ?? null,
    avatar_url: avatarUrl,
    avatar_path: row.avatar_path ?? null,
    marketing_opt_in: Boolean(row.marketing_opt_in),
  };
}

/** Keeps only the allowed fields and tidies empty text into null. */
function cleanPatch(patch) {
  const out = {};
  if ('full_name' in patch) {
    const v = typeof patch.full_name === 'string' ? patch.full_name.trim() : '';
    out.full_name = v === '' ? null : v;
  }
  if ('phone' in patch) {
    const v = typeof patch.phone === 'string' ? patch.phone.trim() : '';
    out.phone = v === '' ? null : v;
  }
  if ('avatar_path' in patch) out.avatar_path = patch.avatar_path || null;
  if ('marketing_opt_in' in patch) out.marketing_opt_in = Boolean(patch.marketing_opt_in);
  return out;
}

/** @returns {import('../../../repositories/types.js').ProfileRepository} */
export function createProfileRepository() {
  const client = () => getClient();

  return {
    async get(opts = {}) {
      const userId = await currentUserId();
      let row = await run(client().from('profiles').select(COLUMNS).eq('id', userId), opts.signal, 'maybe');
      if (!row) {
        // The sign-up trigger normally creates this row; create it once if it is missing.
        await run(client().from('profiles').insert({ id: userId }), opts.signal);
        row = await run(client().from('profiles').select(COLUMNS).eq('id', userId), opts.signal, 'maybe');
      }
      if (!row) throw new AppError('NOT_FOUND');
      return toProfile(row);
    },

    async update(patch, opts = {}) {
      const userId = await currentUserId();
      const values = cleanPatch(patch ?? {});
      if (Object.keys(values).length === 0) throw new AppError('VALIDATION_FAILED', 'Nothing to change.');
      const row = await run(
        client().from('profiles').update(values).eq('id', userId).select(COLUMNS),
        opts.signal,
        'maybe',
      );
      if (!row) throw new AppError('NOT_FOUND');
      return toProfile(row);
    },

    /**
     * Uploads a picture to the private avatars bucket (<user_id>/<file>), saves its PATH on the profile
     * and returns a short-lived signed link. Added to fix the start-up check "profile.uploadAvatar is missing".
     * @param {File} file jpeg, png or webp, at most 1 MB
     * @returns {Promise<{ avatar_url: string|null }>}
     */
    async uploadAvatar(file) {
      const userId = await currentUserId();
      const ext = file && AVATAR_TYPES[file.type];
      if (!ext) throw new AppError('VALIDATION_FAILED', 'Please choose a JPG, PNG or WebP picture.');
      if (!(file.size > 0) || file.size > AVATAR_MAX_BYTES) {
        throw new AppError('VALIDATION_FAILED', 'Please choose a picture under 1 MB.');
      }
      const path = `${userId}/avatar-${Date.now()}.${ext}`;
      const bucket = client().storage.from(AVATAR_BUCKET);
      const { error } = await bucket.upload(path, file, { contentType: file.type, upsert: false, cacheControl: '3600' });
      if (error) throw new AppError('SERVER_ERROR', 'Your picture could not be uploaded. Please try again.');
      try {
        const row = await run(
          client().from('profiles').update({ avatar_path: path }).eq('id', userId).select(COLUMNS),
          undefined,
          'maybe',
        );
        if (!row) throw new AppError('NOT_FOUND');
        const profile = await toProfile(row);
        return { avatar_url: profile.avatar_url };
      } catch (saveError) {
        await bucket.remove([path]).catch(() => {}); // do not leave an unused file behind
        throw saveError;
      }
    },

    /**
     * Files an account deletion request through the Edge Function request-account-deletion (D34).
     * Nothing is deleted here; staff process it later (Phase 8). Asking again returns the open request (created = false).
     * @param {string} [reason] up to 1000 characters
     * @returns {Promise<{ requestId: string, status: string, requestedAt: string, created: boolean }>}
     */
    async requestDeletion(reason, opts = {}) {
      await currentUserId();
      const text = typeof reason === 'string' ? reason.trim().slice(0, 1000) : '';
      const data = await callFunction('request-account-deletion', text ? { reason: text } : {}, { signal: opts.signal });
      const r = data?.result;
      if (!r?.request_id) throw new AppError('SERVER_ERROR');
      return { requestId: r.request_id, status: r.status, requestedAt: r.requested_at, created: Boolean(r.created) };
    },
  };
}

// END OF FILE
