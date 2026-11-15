// @path: src/adapters/storage/admin-content-images.js
/**
 * Content pictures (article covers, banners, homepage sections) in the public `content-images` bucket (PLAN_P8_content 012).
 * Built on the storage repository (./supabase.js), so its own limits and path checks apply here too.
 * One picture = one file. The type (JPG, PNG or WebP) and the size (at most 2 MB) are checked before the upload.
 * Path layout:  <folder>/<picture-key>.<ext>   folder = articles | banners | sections | pages
 * The path is what the content tables store (cover_image_path, image_path, a section's image_url). It only uses letters,
 * digits, "-", "_", "." and "/", which is exactly what the database accepts as a storage path.
 * Staff write access to the bucket is decided by the storage rules (PART 3), not here.
 */
import { AppError } from '../../core/errors.js';
import { createStorageRepository } from './supabase.js';

const BUCKET = 'content-images';
const FOLDERS = ['articles', 'banners', 'sections', 'pages'];
const TYPES = Object.freeze({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' });
export const CONTENT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const PATH = /^(articles|banners|sections|pages)\/[A-Za-z0-9-]{8,64}\.(jpg|png|webp)$/;

function newKey() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  throw new AppError('CONFIG_MISSING', 'This browser cannot make a picture name. Please use a current browser.');
}

/** Checks one picture file. @returns {{ ok: boolean, error: string|null, ext: string|null }} */
export function checkContentImageFile(file) {
  if (!file || typeof file.size !== 'number') return { ok: false, error: 'Choose a picture file.', ext: null };
  const ext = TYPES[file.type];
  if (!ext) return { ok: false, error: 'Use a JPG, PNG or WebP picture.', ext: null };
  if (file.size === 0) return { ok: false, error: 'This picture file is empty.', ext: null };
  if (file.size > CONTENT_IMAGE_MAX_BYTES) return { ok: false, error: 'The picture is too big. Keep it under 2 MB.', ext: null };
  return { ok: true, error: null, ext };
}

export function createAdminContentImagesRepository(storage = createStorageRepository()) {
  return {
    /**
     * Uploads ONE picture and returns where it is stored.
     * @param {'articles'|'banners'|'sections'|'pages'} folder
     * @param {File|Blob} file a JPG, PNG or WebP of at most 2 MB
     * @returns {Promise<{ path: string, url: string }>} path = what the content row stores; url = the public link (for the preview)
     * @throws {AppError} VALIDATION_FAILED for a wrong folder, type or size
     */
    async uploadAdminContentImage(folder, file) {
      if (!FOLDERS.includes(folder)) throw new AppError('VALIDATION_FAILED', 'Choose where the picture belongs.');
      const check = checkContentImageFile(file);
      if (!check.ok) throw new AppError('VALIDATION_FAILED', check.error);
      const path = `${folder}/${newKey()}.${check.ext}`;
      await storage.upload(BUCKET, path, file, { upsert: false });
      return { path, url: storage.getPublicUrl(BUCKET, path) };
    },

    /** Removes picture files nothing uses any more. Only paths this file made are touched. @param {string[]} paths @returns {Promise<number>} */
    async removeAdminContentImages(paths) {
      const list = [...new Set((paths || []).filter((p) => typeof p === 'string' && PATH.test(p)))];
      if (list.length === 0) return 0;
      await storage.remove(BUCKET, list);
      return list.length;
    },

    /** @returns {string} the public link of one stored picture path (the bucket is public) */
    getAdminContentImageUrl(path) {
      return storage.getPublicUrl(BUCKET, path);
    },
  };
}

// END OF FILE
