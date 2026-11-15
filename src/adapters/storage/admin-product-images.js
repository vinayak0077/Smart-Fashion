// @path: src/adapters/storage/admin-product-images.js
/**
 * Product pictures in the public `product-images` bucket (PLAN_P8-B 013).
 * Built on the storage repository (./supabase.js), so the type and size limits and the path checks apply here too.
 * The browser makes the three WebP widths (480, 960, 1600) before upload (D19); this file only stores, removes and links them.
 * Path layout:  products/<product-key>/<picture-key>-<width>.webp   (product-key = the product id, or a draft key for a new product).
 * The product row stores the three paths; the database function admin_product_save writes them.
 */
import { AppError } from '../../core/errors.js';
import { createStorageRepository } from './supabase.js';

const BUCKET = 'product-images';
const WIDTHS = [480, 960, 1600];
const KEY = /^[A-Za-z0-9-]{6,64}$/;

function assertKey(value, label) {
  if (typeof value !== 'string' || !KEY.test(value)) throw new AppError('VALIDATION_FAILED', `The ${label} key is not valid.`);
}

/** @returns {{ path_480: string, path_960: string, path_1600: string }} the three paths for one picture */
export function productImagePaths(productKey, pictureKey) {
  assertKey(productKey, 'product');
  assertKey(pictureKey, 'picture');
  return {
    path_480: `products/${productKey}/${pictureKey}-480.webp`,
    path_960: `products/${productKey}/${pictureKey}-960.webp`,
    path_1600: `products/${productKey}/${pictureKey}-1600.webp`,
  };
}

export function createAdminProductImagesRepository(storage = createStorageRepository()) {
  return {
    /**
     * Uploads the three sizes of ONE picture. If any upload fails, the ones already uploaded are removed again.
     * @param {string} productKey @param {string} pictureKey
     * @param {{ 480: Blob, 960: Blob, 1600: Blob }} files WebP files by width
     * @returns {Promise<{ path_480: string, path_960: string, path_1600: string }>}
     */
    async uploadAdminProductImage(productKey, pictureKey, files) {
      const paths = productImagePaths(productKey, pictureKey);
      for (const width of WIDTHS) {
        if (!files || !files[width]) throw new AppError('VALIDATION_FAILED', `The ${width}px picture is missing.`);
      }
      const done = [];
      try {
        for (const width of WIDTHS) {
          const path = paths[`path_${width}`];
          await storage.upload(BUCKET, path, files[width], { upsert: false });
          done.push(path);
        }
      } catch (error) {
        if (done.length) await storage.remove(BUCKET, done).catch(() => {});
        throw error;
      }
      return paths;
    },

    /** Removes picture files (after the product was saved and nothing uses them). Never throws for a missing file. @param {string[]} paths */
    async removeAdminProductImages(paths) {
      const list = [...new Set((paths || []).filter((p) => typeof p === 'string' && p.startsWith('products/')))];
      if (list.length === 0) return 0;
      await storage.remove(BUCKET, list);
      return list.length;
    },

    /** @returns {string} the public link of one picture file (the bucket is public) */
    getAdminProductImageUrl(path) {
      return storage.getPublicUrl(BUCKET, path);
    },
  };
}

// END OF FILE
