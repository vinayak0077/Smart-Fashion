/**
 * FileStorageRepository for Supabase Storage (PART 3.6).
 * Public buckets (product-images, content-images) have URLs that never expire.
 * Private buckets (avatars, return-evidence, support-files) are read only through short-lived signed URLs.
 * Private paths: avatars  <user_id>/<file>;  return-evidence and support-files  <user_id>/<request_id>/<file>.
 * The type and size limits are enforced by the bucket itself; the checks here only give a friendlier message first.
 */
import { getClient } from '../backend/supabase/client.js';
import { toAppError } from '../backend/supabase/errors.js';
import { AppError } from '../../core/errors.js';

const LIMITS = Object.freeze({
  'product-images': { bytes: 2 * 1024 * 1024, types: ['image/webp', 'image/jpeg', 'image/png'] },
  'content-images': { bytes: 3 * 1024 * 1024, types: ['image/webp', 'image/jpeg', 'image/png'] },
  avatars: { bytes: 1 * 1024 * 1024, types: ['image/webp', 'image/jpeg', 'image/png'] },
  'return-evidence': { bytes: 5 * 1024 * 1024, types: ['image/webp', 'image/jpeg', 'image/png'] },
  'support-files': { bytes: 5 * 1024 * 1024, types: ['image/webp', 'image/jpeg', 'image/png', 'application/pdf'] },
});

const SIGNED_URL_SECONDS = 300;

function assertBucket(bucket) {
  if (!Object.prototype.hasOwnProperty.call(LIMITS, bucket)) {
    throw new AppError('VALIDATION_FAILED', 'Unknown storage area.');
  }
}

/** Refuses ".." and absolute paths so a path can never escape its folder. */
function assertPath(path) {
  if (typeof path !== 'string' || !path || path.startsWith('/') || path.split('/').includes('..')) {
    throw new AppError('VALIDATION_FAILED', 'That file path is not allowed.');
  }
}

export function createStorageRepository() {
  return {
    /**
     * @param {string} bucket
     * @param {string} path
     * @param {File|Blob} file
     * @param {{ upsert?: boolean }} [opts]
     * @returns {Promise<{ path: string }>}
     */
    async upload(bucket, path, file, opts = {}) {
      assertBucket(bucket);
      assertPath(path);
      const limit = LIMITS[bucket];
      if (!file || typeof file.size !== 'number') throw new AppError('VALIDATION_FAILED', 'Please choose a file.');
      if (file.size > limit.bytes) {
        throw new AppError('VALIDATION_FAILED', `That file is too large (limit ${Math.round(limit.bytes / 1048576)} MB).`);
      }
      if (!limit.types.includes(file.type)) throw new AppError('VALIDATION_FAILED', 'That file type is not allowed.');
      const { data, error } = await getClient().storage.from(bucket).upload(path, file, {
        contentType: file.type,
        upsert: Boolean(opts.upsert),
        cacheControl: '3600',
      });
      if (error) throw toAppError(error);
      return { path: data.path };
    },

    /** Only for the two public buckets. @returns {string} */
    getPublicUrl(bucket, path) {
      assertBucket(bucket);
      assertPath(path);
      if (bucket !== 'product-images' && bucket !== 'content-images') {
        throw new AppError('VALIDATION_FAILED', 'That file is private.');
      }
      return getClient().storage.from(bucket).getPublicUrl(path).data.publicUrl;
    },

    /** Private buckets: a link that stops working after a few minutes. @returns {Promise<string>} */
    async getSignedUrl(bucket, path, seconds = SIGNED_URL_SECONDS) {
      assertBucket(bucket);
      assertPath(path);
      const { data, error } = await getClient().storage.from(bucket).createSignedUrl(path, Math.min(seconds, 3600));
      if (error) throw toAppError(error);
      return data.signedUrl;
    },

    async remove(bucket, paths) {
      assertBucket(bucket);
      const list = Array.isArray(paths) ? paths : [paths];
      list.forEach(assertPath);
      const { error } = await getClient().storage.from(bucket).remove(list);
      if (error) throw toAppError(error);
    },
  };
}

// END OF FILE
