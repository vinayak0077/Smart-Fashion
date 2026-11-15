/**
 * profileService (CONTRACTS section 4).
 *
 * Only 4 profile fields can be changed from the browser: full_name, phone, avatar, marketing_opt_in.
 * Everything is checked here for a friendly message; the database checks again.
 */
import { AppError } from '../core/errors.js';
import { isBlank, isIndianPhone, normalizeIndianPhone } from '../core/validate.js';
import { getRepos } from '../repositories/registry.js';

const EDITABLE = ['full_name', 'phone', 'marketing_opt_in'];
const MAX_AVATAR_BYTES = 1024 * 1024; // same as the avatars bucket and the adapter (DECISIONS_LOG P1-14)
const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function requireSignedIn() {
  // The repository also refuses signed-out callers; this gives a faster, clearer error.
  return getRepos().auth.getSession().then((s) => {
    if (!s) throw new AppError('AUTH_REQUIRED');
    return s;
  });
}

export const profileService = {
  /** @returns {Promise<import('../repositories/types.js').Profile>} */
  async getProfile(opts = {}) {
    await requireSignedIn();
    return getRepos().profile.get(opts);
  },

  /**
   * @param {Partial<import('../repositories/types.js').Profile>} patch only full_name, phone, marketing_opt_in are used
   * @returns {Promise<import('../repositories/types.js').Profile>}
   */
  async updateProfile(patch = {}, opts = {}) {
    await requireSignedIn();
    const clean = {};
    for (const key of EDITABLE) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) clean[key] = patch[key];
    }
    if ('full_name' in clean) {
      if (isBlank(clean.full_name)) throw new AppError('VALIDATION_FAILED', 'Enter your full name.', { field: 'full_name' });
      clean.full_name = String(clean.full_name).trim();
    }
    if ('phone' in clean) {
      if (isBlank(clean.phone)) {
        clean.phone = null;
      } else if (!isIndianPhone(clean.phone)) {
        throw new AppError('VALIDATION_FAILED', 'Enter a valid 10-digit mobile number.', { field: 'phone' });
      } else {
        clean.phone = normalizeIndianPhone(clean.phone);
      }
    }
    if ('marketing_opt_in' in clean) clean.marketing_opt_in = Boolean(clean.marketing_opt_in);
    if (Object.keys(clean).length === 0) return getRepos().profile.get(opts);
    return getRepos().profile.update(clean, opts);
  },

  /** @param {File} file @returns {Promise<{ avatar_url: string }>} */
  async uploadAvatar(file, opts = {}) {
    await requireSignedIn();
    if (!file || typeof file.size !== 'number') throw new AppError('VALIDATION_FAILED', 'Choose a picture to upload.');
    if (!AVATAR_TYPES.includes(file.type)) {
      throw new AppError('VALIDATION_FAILED', 'Use a JPG, PNG or WebP picture.', { field: 'avatar' });
    }
    if (file.size > MAX_AVATAR_BYTES) {
      throw new AppError('VALIDATION_FAILED', 'The picture must be 1 MB or smaller.', { field: 'avatar' });
    }
    return getRepos().profile.uploadAvatar(file, opts);
  },

  /**
   * Records a deletion request (Edge Function request-account-deletion). The account is not deleted at once; staff process it later.
   * @returns {Promise<{ requestId: string, status: string, requestedAt: string, created: boolean }>} created = false when a request was already open
   */
  async requestAccountDeletion(reason = '', opts = {}) {
    await requireSignedIn();
    const text = typeof reason === 'string' ? reason.trim().slice(0, 1000) : '';
    return getRepos().profile.requestDeletion(text, opts);
  },
};

// END OF FILE
