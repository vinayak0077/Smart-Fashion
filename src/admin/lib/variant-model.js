// @path: src/admin/lib/variant-model.js
/**
 * variant-model.js (PLAN_P8-B 003): colours, sizes and SKU rows of one product (D04: product -> colours -> size variants).
 * Pure. Rows are matched to colours by the colour's `slug` (a new colour has no id yet).
 * Stock is NOT stored on the variant row: it lives in the inventory tables; `opening_stock` here is only the starting
 * quantity written when a NEW variant is created. Changing stock later is the Inventory module.
 */
import { slugify } from './slug.js';
import { minorToRupees, rupeesToMinor } from './product-model.js';

export const COLOR_NAME_MAX = 80;
export const SKU_MAX = 64;
export const SIZE_MAX = 20;
export const MAX_COLORS = 20;
export const MAX_VARIANTS = 200;
export const MAX_STOCK = 1000000;
export const MAX_WEIGHT_GRAMS = 100000;
export const COMMON_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const HEX = /^#[0-9a-fA-F]{6}$/;

const text = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * @param {Array<{ id?: string, name: string, slug?: string, swatch_hex?: string, is_active?: boolean }>} colors
 * @returns {{ ok: boolean, value: object[], errors: Array<Record<string,string>> }} errors[i] belongs to colors[i]
 */
export function validateColors(colors) {
  const list = Array.isArray(colors) ? colors : [];
  const errors = list.map(() => ({}));
  const seen = new Set();
  const value = list.map((c, i) => {
    const name = text(c.name);
    if (!name) errors[i].name = 'Enter the colour name.';
    else if (name.length > COLOR_NAME_MAX) errors[i].name = `Use at most ${COLOR_NAME_MAX} characters.`;
    const slug = text(c.slug) || slugify(name);
    if (name && !slug) errors[i].name = 'Use letters or numbers in the colour name.';
    else if (slug && seen.has(slug)) errors[i].name = 'Two colours have the same name.';
    seen.add(slug);
    const hex = text(c.swatch_hex);
    if (hex && !HEX.test(hex)) errors[i].swatch_hex = 'Choose a colour sample (like #1a2b3c).';
    return { id: c.id || undefined, name, slug, swatch_hex: hex || null, sort_order: i, is_active: c.is_active !== false };
  });
  if (list.length > MAX_COLORS) errors[0] = { ...errors[0], name: `At most ${MAX_COLORS} colours.` };
  return { ok: errors.every((e) => Object.keys(e).length === 0), value, errors };
}

/** SKU text made from a prefix, colour and size: ("SF-SHIRT","Navy Blue","M") -> "SF-SHIRT-NAVY-BLUE-M". */
export function makeSku(prefix, colorName, size) {
  return [prefix, colorName, size]
    .map((part) => String(part ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, ''))
    .filter(Boolean)
    .join('-')
    .slice(0, SKU_MAX);
}

/**
 * Adds one row for every colour x size that does not exist yet. Existing rows are kept as they are.
 * @returns {object[]} the full list (existing first, then the new rows)
 */
export function buildVariantMatrix(colors, sizes, existing = [], { skuPrefix = '' } = {}) {
  const have = new Set(existing.filter((v) => !v.deleted_at).map((v) => `${v.color}\u0000${String(v.size).toUpperCase()}`));
  const added = [];
  for (const color of colors) {
    for (const size of sizes) {
      const key = `${color.slug}\u0000${String(size).toUpperCase()}`;
      if (have.has(key)) continue;
      have.add(key);
      added.push({ color: color.slug, size: String(size), sku: makeSku(skuPrefix, color.name, size), price: '', weight_grams: '', opening_stock: '0', is_active: true });
    }
  }
  return [...existing, ...added];
}

function wholeNumber(value, max) {
  const raw = String(value ?? '').trim();
  if (raw === '') return { empty: true };
  if (!/^\d{1,9}$/.test(raw)) return { bad: true };
  const n = Number(raw);
  return n > max ? { bad: true } : { n };
}

/**
 * @param {Array<{ id?: string, sku: string, color: string, size: string, price?: string, weight_grams?: string|number, opening_stock?: string|number, is_active?: boolean }>} variants
 * @param {{ colorSlugs: string[], takenSkus?: string[], requireOne?: boolean }} ctx takenSkus = SKUs of variants of OTHER products
 * @returns {{ ok: boolean, value: object[], errors: Array<Record<string,string>>, message: string }}
 */
export function validateVariants(variants, { colorSlugs = [], takenSkus = [], requireOne = false } = {}) {
  const list = Array.isArray(variants) ? variants : [];
  const errors = list.map(() => ({}));
  const skus = new Map();
  const pairs = new Set();
  const taken = new Set(takenSkus.map((s) => String(s).toLowerCase()));
  const value = list.map((v, i) => {
    const sku = text(v.sku);
    if (!sku) errors[i].sku = 'Enter a SKU.';
    else if (sku.length > SKU_MAX) errors[i].sku = `Use at most ${SKU_MAX} characters.`;
    else if (skus.has(sku.toLowerCase())) errors[i].sku = 'This SKU is used twice.';
    else if (taken.has(sku.toLowerCase())) errors[i].sku = 'Another product already uses this SKU.';
    skus.set(sku.toLowerCase(), true);
    const size = text(v.size);
    if (!size) errors[i].size = 'Enter a size.';
    else if (size.length > SIZE_MAX) errors[i].size = `Use at most ${SIZE_MAX} characters.`;
    if (!colorSlugs.includes(v.color)) errors[i].color = 'Choose one of this product\'s colours.';
    const pair = `${v.color}\u0000${size.toUpperCase()}`;
    if (size && pairs.has(pair)) errors[i].size = 'This colour and size already exist.';
    pairs.add(pair);
    let price = null;
    if (text(v.price) !== '') {
      price = rupeesToMinor(v.price);
      if (price === null) errors[i].price = 'Enter an amount in rupees, or leave empty.';
    }
    const weight = wholeNumber(v.weight_grams, MAX_WEIGHT_GRAMS);
    if (weight.bad) errors[i].weight_grams = 'Enter whole grams, or leave empty.';
    const stock = wholeNumber(v.opening_stock ?? 0, MAX_STOCK);
    if (stock.bad) errors[i].opening_stock = 'Stock must be a whole number, 0 or more.';
    return {
      id: v.id || undefined, color: v.color, size, sku,
      price_override_minor: price, weight_grams: weight.empty || weight.bad ? null : weight.n,
      opening_stock: stock.empty || stock.bad ? 0 : stock.n, sort_order: i, is_active: v.is_active !== false,
    };
  });
  let message = '';
  if (list.length > MAX_VARIANTS) message = `At most ${MAX_VARIANTS} variants per product.`;
  else if (requireOne && value.filter((v) => v.is_active).length === 0) message = 'Add at least one active size before publishing.';
  const ok = !message && errors.every((e) => Object.keys(e).length === 0);
  return { ok, value, errors, message };
}

/** Form row from a saved variant (price in rupees text). */
export function toFormRow(variant, colorSlugById = {}) {
  return {
    id: variant.id, sku: variant.sku, size: variant.size, color: colorSlugById[variant.color_id] || variant.color || '',
    price: variant.price_override_minor === null || variant.price_override_minor === undefined ? '' : minorToRupees(variant.price_override_minor),
    weight_grams: variant.weight_grams ?? '', opening_stock: '', is_active: variant.is_active !== false,
  };
}

// END OF FILE
