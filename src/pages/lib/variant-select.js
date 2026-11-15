/**
 * Variant selection logic for the product page (D04, PLAN_P3 020). Pure functions: no DOM, no network.
 *
 * Model: one product -> colors -> size variants. The color lives in the URL as ?color=<slug>.
 * A variant is { id, sku, color, size, price_minor, compare_at_minor, image_url } (CONTRACTS section 2).
 * Optional extra fields are used when present: variant.color_slug, variant.swatch_hex, image.color_slug.
 * When there is no color_slug, the slug is made from the color name ("Navy Blue" -> "navy-blue").
 * Stock comes from productService.getAvailability: { [variantId]: { available } }. A missing entry means "unknown",
 * never "in stock": the buy box must wait for it before it enables Add to Cart.
 */

export const DEFAULT_MAX_QUANTITY = 10; // upper limit per cart line when stock allows more; cartService has the final say
export const LOW_STOCK_AT = 5;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SIZE_ORDER = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', 'FREE', 'ONE SIZE'];

/** "Navy Blue" -> "navy-blue". */
export function slugify(text) {
  return String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function colorSlug(variant) {
  return variant?.color_slug || slugify(variant?.color);
}

/** Reads ?color= from a query string. Returns '' when missing or not a valid slug. */
export function parseColorParam(search) {
  const raw = new URLSearchParams(typeof search === 'string' ? search : '').get('color');
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return SLUG_RE.test(value) ? value : '';
}

/** New query string (with the leading "?", or "" when empty) that sets or removes color and keeps other keys. */
export function colorQuery(search, slug) {
  const params = new URLSearchParams(typeof search === 'string' ? search : '');
  if (slug && SLUG_RE.test(slug)) params.set('color', slug);
  else params.delete('color');
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** Sorts sizes: S M L XL..., then numbers (30 32 34), then anything else A-Z. */
export function compareSizes(a, b) {
  const ua = String(a).toUpperCase();
  const ub = String(b).toUpperCase();
  const ia = SIZE_ORDER.indexOf(ua);
  const ib = SIZE_ORDER.indexOf(ub);
  if (ia !== -1 || ib !== -1) {
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  }
  const na = Number(ua);
  const nb = Number(ub);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  if (Number.isFinite(na)) return -1;
  if (Number.isFinite(nb)) return 1;
  return ua.localeCompare(ub);
}

/** @returns {{ slug: string, name: string, swatch_hex: string|null, image_url: string|null }[]} in order of first appearance */
export function getColors(variants) {
  const map = new Map();
  for (const v of Array.isArray(variants) ? variants : []) {
    const slug = colorSlug(v);
    if (!slug) continue;
    if (!map.has(slug)) map.set(slug, { slug, name: v.color || slug, swatch_hex: v.swatch_hex ?? null, image_url: v.image_url ?? null });
    else if (!map.get(slug).image_url && v.image_url) map.get(slug).image_url = v.image_url;
  }
  return [...map.values()];
}

export function findVariant(variants, color, size) {
  if (!color || !size) return null;
  return (variants ?? []).find((v) => colorSlug(v) === color && v.size === size) ?? null;
}

/**
 * Starting choice. A valid ?color= wins; a product with one color selects it; otherwise the person must choose.
 * @returns {{ color: string|null, size: string|null }}
 */
export function initialSelection(variants, search = '') {
  const colors = getColors(variants);
  const wanted = parseColorParam(search);
  if (wanted && colors.some((c) => c.slug === wanted)) return { color: wanted, size: null };
  if (colors.length === 1) return { color: colors[0].slug, size: null };
  return { color: null, size: null };
}

/** The color whose pictures the gallery shows: the chosen one, or the first color while none is chosen. */
export function galleryColor(variants, selection) {
  return selection?.color || getColors(variants)[0]?.slug || null;
}

/** Selecting a color keeps the size only when that size exists in the new color. */
export function selectColor(variants, selection, color) {
  const size = selection.size && findVariant(variants, color, selection.size) ? selection.size : null;
  return { color, size };
}

export function selectSize(selection, size) {
  return { ...selection, size };
}

/** Available units for a variant: a number, or null when stock has not been loaded for it. */
export function availableFor(variant, availability) {
  const entry = variant ? availability?.[variant.id] : undefined;
  return Number.isFinite(entry?.available) ? Math.max(0, Math.floor(entry.available)) : null;
}

/**
 * Size buttons. With a color chosen, each size shows that color's stock. With no color chosen, a size counts as
 * in stock when any color has it.
 * @returns {{ size: string, variantId: string|null, available: number|null, inStock: boolean }[]}
 */
export function sizeOptions(variants, color, availability) {
  const sizes = [...new Set((variants ?? []).map((v) => v.size).filter(Boolean))].sort(compareSizes);
  return sizes.map((size) => {
    const pool = (variants ?? []).filter((v) => v.size === size && (!color || colorSlug(v) === color));
    const counts = pool.map((v) => availableFor(v, availability));
    const known = counts.filter((n) => n !== null);
    const available = known.length ? Math.max(...known) : null;
    return { size, variantId: color ? (pool[0]?.id ?? null) : null, available, inStock: available !== null && available > 0 };
  });
}

/** Color swatches with stock. When a size is chosen, a color is in stock only if it has that size in stock. */
export function colorOptions(variants, size, availability) {
  return getColors(variants).map((c) => {
    const pool = (variants ?? []).filter((v) => colorSlug(v) === c.slug && (!size || v.size === size));
    const counts = pool.map((v) => availableFor(v, availability)).filter((n) => n !== null);
    const available = counts.length ? Math.max(...counts) : null;
    return { ...c, available, inStock: available !== null && available > 0 };
  });
}

/** What the person still has to choose: [], ['size'], ['color'] or ['color','size']. Size is not asked when no size exists. */
export function missingChoices(variants, selection) {
  const missing = [];
  if (getColors(variants).length > 0 && !selection?.color) missing.push('color');
  if ((variants ?? []).some((v) => v.size) && !selection?.size) missing.push('size');
  return missing;
}

export function missingMessage(missing) {
  if (!missing || missing.length === 0) return '';
  if (missing.length === 1) return `Please choose a ${missing[0]}.`;
  return `Please choose a ${missing[0]} and a ${missing[1]}.`;
}

/** @returns {{ state: 'unknown'|'out'|'low'|'in', text: string }} */
export function stockStatus(available) {
  if (available === null || available === undefined) return { state: 'unknown', text: '' };
  if (available <= 0) return { state: 'out', text: 'Out of stock' };
  if (available <= LOW_STOCK_AT) return { state: 'low', text: available === 1 ? 'Only 1 left' : `Only ${available} left` };
  return { state: 'in', text: 'In stock' };
}

/** Most the person may add: stock first, then the per-line limit. 0 when out of stock or stock is unknown. */
export function maxQuantity(available, cap = DEFAULT_MAX_QUANTITY) {
  if (available === null || available === undefined || available <= 0) return 0;
  return Math.min(available, cap);
}

export function clampQuantity(quantity, max) {
  const n = Number.isFinite(quantity) ? Math.floor(quantity) : 1;
  if (max <= 0) return 1;
  return Math.min(Math.max(n, 1), max);
}

/** Whole-number discount percentage, or 0 when there is no real discount. */
export function discountPercent(priceMinor, compareAtMinor) {
  if (!Number.isFinite(priceMinor) || !Number.isFinite(compareAtMinor) || compareAtMinor <= priceMinor || compareAtMinor <= 0) return 0;
  return Math.round((1 - priceMinor / compareAtMinor) * 100);
}

/**
 * Price to show. A chosen variant gives its own price. Otherwise: the lowest price, with `from: true` when prices differ.
 * @returns {{ price_minor: number, compare_at_minor: number|null, from: boolean, percent: number }|null}
 */
export function priceFor(product, variant) {
  const source = variant ?? null;
  if (source) {
    const compare = source.compare_at_minor > source.price_minor ? source.compare_at_minor : null;
    return { price_minor: source.price_minor, compare_at_minor: compare, from: false, percent: discountPercent(source.price_minor, compare) };
  }
  const priced = (product?.variants ?? []).filter((v) => Number.isFinite(v.price_minor));
  if (priced.length === 0) {
    if (!Number.isFinite(product?.price_minor)) return null;
    const compare = product.compare_at_minor > product.price_minor ? product.compare_at_minor : null;
    return { price_minor: product.price_minor, compare_at_minor: compare, from: false, percent: discountPercent(product.price_minor, compare) };
  }
  const lowest = priced.reduce((a, b) => (b.price_minor < a.price_minor ? b : a));
  const same = priced.every((v) => v.price_minor === lowest.price_minor);
  const compare = lowest.compare_at_minor > lowest.price_minor ? lowest.compare_at_minor : null;
  return { price_minor: lowest.price_minor, compare_at_minor: compare, from: !same, percent: discountPercent(lowest.price_minor, compare) };
}

/**
 * Gallery pictures for a color: that color's own pictures plus shared ones (no color). If none are tagged for the color,
 * every picture is shown. The chosen color's variant picture goes first when it is not already in the list.
 * @returns {{ url: string, alt: string }[]}
 */
export function imagesForColor(product, color) {
  const all = (product?.images ?? []).filter((i) => i && i.url);
  const tag = (i) => i.color_slug || (i.color ? slugify(i.color) : '');
  let list = color ? all.filter((i) => !tag(i) || tag(i) === color) : all.filter((i) => !tag(i));
  if (list.length === 0) list = all;
  const own = color ? (product?.variants ?? []).find((v) => colorSlug(v) === color && v.image_url)?.image_url : null;
  if (own && !list.some((i) => i.url === own)) list = [{ url: own, alt: product?.name ?? '' }, ...list];
  return list.map((i) => ({ url: i.url, alt: i.alt || product?.name || '' }));
}

// END OF FILE
