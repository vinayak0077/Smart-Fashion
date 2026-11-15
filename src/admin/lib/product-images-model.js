// @path: src/admin/lib/product-images-model.js
/**
 * product-images-model.js (PLAN_P8-B 005): rules for product pictures (D19: the browser makes three WebP widths).
 * Pure. The page does the real resizing with a canvas; this file decides what is allowed, the target sizes,
 * the storage paths, the order and the alt text check.
 */
export const WIDTHS = [480, 960, 1600];
export const PATH_KEYS = { 480: 'path_480', 960: 'path_960', 1600: 'path_1600' };
export const MAX_IMAGES = 12;
export const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
export const MIN_SOURCE_WIDTH = 480;
export const ALT_MAX = 200;
export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** @param {{ type?: string, size?: number }} file @returns {string} an error message, or '' when fine */
export function checkSourceFile(file) {
  if (!file || !ALLOWED_TYPES.includes(file.type)) return 'Use a JPG, PNG or WebP picture.';
  if (!Number.isFinite(file.size) || file.size <= 0) return 'This file is empty.';
  if (file.size > MAX_SOURCE_BYTES) return `Pictures can be at most ${MAX_SOURCE_BYTES / 1024 / 1024} MB.`;
  return '';
}

/** @returns {string} an error message, or '' when the picture is big enough */
export function checkSourceSize(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return 'We could not read this picture.';
  if (width < MIN_SOURCE_WIDTH) return `The picture is too small. Use one at least ${MIN_SOURCE_WIDTH} pixels wide.`;
  return '';
}

/** Sizes to make from a source: never bigger than the source, same shape. [{ key:'path_480', width, height }] */
export function targetSizes(width, height) {
  return WIDTHS.map((target) => {
    const w = Math.min(target, width);
    return { key: PATH_KEYS[target], width: w, height: Math.max(1, Math.round((height * w) / width)) };
  });
}

/** Storage path of one width. Stays inside the product's own folder. */
export function storagePath(productId, imageId, width) {
  return `products/${productId}/${imageId}-${width}.webp`;
}

/** Fixes sort_order to 0, 1, 2... in the array order. Returns new objects. */
export function renumber(images) {
  return images.map((image, index) => ({ ...image, sort_order: index }));
}

/** Moves one picture; returns a new, renumbered list. */
export function moveImage(images, from, to) {
  const out = [...images];
  if (from < 0 || from >= out.length) return renumber(out);
  const target = Math.min(Math.max(to, 0), out.length - 1);
  const [item] = out.splice(from, 1);
  out.splice(target, 0, item);
  return renumber(out);
}

/**
 * @param {Array<{ alt_text?: string, color?: string|null }>} images color = the colour slug or null (shared by all colours)
 * @param {{ colorSlugs?: string[], requireOne?: boolean }} ctx
 * @returns {{ ok: boolean, errors: Array<Record<string,string>>, message: string }}
 */
export function validateImages(images, { colorSlugs = [], requireOne = false } = {}) {
  const list = Array.isArray(images) ? images : [];
  const errors = list.map((image) => {
    const e = {};
    const alt = typeof image.alt_text === 'string' ? image.alt_text.trim() : '';
    if (!alt) e.alt_text = 'Describe the picture (alt text).';
    else if (alt.length > ALT_MAX) e.alt_text = `Use at most ${ALT_MAX} characters.`;
    if (image.color && !colorSlugs.includes(image.color)) e.color = 'Choose one of this product\'s colours, or all colours.';
    return e;
  });
  let message = '';
  if (list.length > MAX_IMAGES) message = `At most ${MAX_IMAGES} pictures per product.`;
  else if (requireOne && list.length === 0) message = 'Add at least one picture before publishing.';
  return { ok: !message && errors.every((e) => Object.keys(e).length === 0), errors, message };
}

// END OF FILE
