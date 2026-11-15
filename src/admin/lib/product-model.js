// @path: src/admin/lib/product-model.js
/**
 * product-model.js (PLAN_P8-B 001): form checks and display helpers for the product form.
 * Pure functions. The database repeats the rules (CHECK constraints on `products`); these give clear messages first.
 * Prices are typed in rupees ("1299.50") and become whole paise without floating point (D05).
 * Dates come from datetime-local boxes (the browser's own time zone) and become ISO text.
 */
import { slugError, slugify } from './slug.js';

export const NAME_MAX = 200;
export const SHORT_DESCRIPTION_MAX = 300;
export const DESCRIPTION_MAX = 20000;
export const FIT_MAX = 60;
export const TEXT_MAX = 1000;
export const META_TITLE_MAX = 160;
export const META_DESCRIPTION_MAX = 320;
export const MAX_PRICE_MINOR = 1000000000; // 1 crore rupees; keeps all price maths far below 2^53
export const MAX_RELATED = 12;
export const STATUSES = ['draft', 'published', 'archived'];
export const STATUS_LABELS = { draft: 'Draft', published: 'Published', archived: 'Archived' };
export const STATE_LABELS = { draft: 'Draft', archived: 'Archived', deleted: 'Deleted', scheduled: 'Scheduled', live: 'Live' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const orNull = (v) => (text(v) === '' ? null : text(v));

/** "1299.5" -> 129950. Returns null when the text is not a price with at most 2 decimals. */
export function rupeesToMinor(value) {
  const raw = String(value ?? '').trim().replace(/,/g, '');
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0') || 0);
}

/** 129950 -> "1299.50" (for form boxes). */
export function minorToRupees(minor) {
  if (!Number.isInteger(minor) || minor < 0) return '';
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
}

function parseDate(raw) {
  const t = text(raw);
  if (!t) return { empty: true, iso: null, bad: false };
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? { empty: false, iso: null, bad: true } : { empty: false, iso: d.toISOString(), bad: false };
}

function checkPrice(raw, label, errors, key, { required }) {
  if (text(raw) === '') {
    if (required) errors[key] = `Enter the ${label}.`;
    return null;
  }
  const minor = rupeesToMinor(raw);
  if (minor === null) errors[key] = 'Enter an amount in rupees, like 1299 or 1299.50.';
  else if (minor > MAX_PRICE_MINOR) errors[key] = 'This amount is too large.';
  else return minor;
  return null;
}

function idArray(value, key, errors, { max = 200, exclude } = {}) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors[key] = 'Choose from the list.';
    return [];
  }
  const unique = [...new Set(value)];
  if (unique.some((id) => !UUID.test(id))) errors[key] = 'Choose from the list.';
  else if (exclude && unique.includes(exclude)) errors[key] = 'A product cannot be related to itself.';
  else if (unique.length > max) errors[key] = `Choose at most ${max}.`;
  return unique;
}

/**
 * @param {object} input form values (prices in rupees text)
 * @param {{ id?: string, takenSlugs?: string[] }} [ctx] takenSlugs = slugs of OTHER products
 * @returns {{ ok: boolean, value?: object, errors: Record<string,string> }}
 */
export function validateProduct(input = {}, ctx = {}) {
  const errors = {};
  const name = text(input.name);
  if (!name) errors.name = 'Enter a product name.';
  else if (name.length > NAME_MAX) errors.name = `Use at most ${NAME_MAX} characters.`;

  const slug = text(input.slug) || slugify(name);
  const slugProblem = slugError(slug);
  if (slugProblem) errors.slug = slugProblem;
  else if ((ctx.takenSlugs || []).includes(slug)) errors.slug = 'Another product already uses this web address name.';

  const shortDescription = orNull(input.short_description);
  if (shortDescription && shortDescription.length > SHORT_DESCRIPTION_MAX) errors.short_description = `Use at most ${SHORT_DESCRIPTION_MAX} characters.`;
  const description = orNull(input.description_md);
  if (description && description.length > DESCRIPTION_MAX) errors.description_md = `Use at most ${DESCRIPTION_MAX} characters.`;
  const fit = orNull(input.fit);
  if (fit && fit.length > FIT_MAX) errors.fit = `Use at most ${FIT_MAX} characters.`;
  const fabric = orNull(input.fabric);
  if (fabric && fabric.length > TEXT_MAX) errors.fabric = `Use at most ${TEXT_MAX} characters.`;
  const care = orNull(input.care);
  if (care && care.length > TEXT_MAX) errors.care = `Use at most ${TEXT_MAX} characters.`;
  const metaTitle = orNull(input.meta_title);
  if (metaTitle && metaTitle.length > META_TITLE_MAX) errors.meta_title = `Use at most ${META_TITLE_MAX} characters.`;
  const metaDescription = orNull(input.meta_description);
  if (metaDescription && metaDescription.length > META_DESCRIPTION_MAX) errors.meta_description = `Use at most ${META_DESCRIPTION_MAX} characters.`;

  const status = text(input.status) || 'draft';
  if (!STATUSES.includes(status)) errors.status = 'Choose a status.';

  const taxClass = orNull(input.tax_class_id);
  if (taxClass && !UUID.test(taxClass)) errors.tax_class_id = 'Choose a tax class from the list.';
  if (status === 'published' && !taxClass) errors.tax_class_id = 'Choose a tax class before publishing (prices and invoices need it).';
  const sizeGuide = orNull(input.size_guide_id);
  if (sizeGuide && !UUID.test(sizeGuide)) errors.size_guide_id = 'Choose a size guide from the list.';

  const base = checkPrice(input.base_price, 'regular price', errors, 'base_price', { required: true });
  if (base === 0) errors.base_price = 'The regular price must be more than 0.';
  const sale = checkPrice(input.sale_price, 'sale price', errors, 'sale_price', { required: false });
  const start = parseDate(input.sale_start);
  const end = parseDate(input.sale_end);
  if (start.bad) errors.sale_start = 'Enter a valid date and time.';
  if (end.bad) errors.sale_end = 'Enter a valid date and time.';
  if (!errors.sale_price && sale !== null) {
    if (base !== null && !errors.base_price && sale >= base) errors.sale_price = 'The sale price must be lower than the regular price.';
    if (start.empty && !errors.sale_start) errors.sale_start = 'Enter when the sale starts.';
    if (end.empty && !errors.sale_end) errors.sale_end = 'Enter when the sale ends.';
    if (start.iso && end.iso && Date.parse(end.iso) <= Date.parse(start.iso)) errors.sale_end = 'The sale must end after it starts.';
  } else if (!errors.sale_price && sale === null && (!start.empty || !end.empty)) {
    errors.sale_price = 'Enter the sale price, or clear the sale dates.';
  }

  const publish = parseDate(input.publish_at);
  if (publish.bad) errors.publish_at = 'Enter a valid date and time.';

  const categoryIds = idArray(input.category_ids, 'category_ids', errors, { max: 20 });
  if (status === 'published' && categoryIds.length === 0 && !errors.category_ids) errors.category_ids = 'Choose at least one category before publishing.';
  const collectionIds = idArray(input.collection_ids, 'collection_ids', errors, { max: 50 });
  const relatedIds = idArray(input.related_ids, 'related_ids', errors, { max: MAX_RELATED, exclude: ctx.id });

  if (Object.keys(errors).length) return { ok: false, errors };
  const hasSale = sale !== null;
  return {
    ok: true,
    errors,
    value: {
      name, slug, short_description: shortDescription, description_md: description, status,
      publish_at: publish.iso, base_price_minor: base, sale_price_minor: hasSale ? sale : null,
      sale_start: hasSale ? start.iso : null, sale_end: hasSale ? end.iso : null,
      tax_class_id: taxClass, fit, fabric, care, size_guide_id: sizeGuide,
      meta_title: metaTitle, meta_description: metaDescription,
      category_ids: categoryIds, collection_ids: collectionIds, related_ids: relatedIds,
    },
  };
}

/** @returns {'deleted'|'archived'|'draft'|'scheduled'|'live'} how the shop treats this product right now (D22) */
export function stateOf(product, now = new Date()) {
  if (product.deleted_at) return 'deleted';
  if (product.status === 'archived') return 'archived';
  if (product.status !== 'published') return 'draft';
  if (product.publish_at && new Date(product.publish_at) > now) return 'scheduled';
  return 'live';
}

/** The price a shopper pays before any variant override: sale price only inside its window (D22). */
export function currentPriceMinor(product, now = new Date()) {
  const sale = product.sale_price_minor;
  if (sale === null || sale === undefined || !product.sale_start || !product.sale_end) return product.base_price_minor;
  return new Date(product.sale_start) <= now && now < new Date(product.sale_end) ? sale : product.base_price_minor;
}

/** Whole-number percent off, or 0. */
export function discountPercent(product, now = new Date()) {
  const current = currentPriceMinor(product, now);
  if (!product.base_price_minor || current >= product.base_price_minor) return 0;
  return Math.round(((product.base_price_minor - current) / product.base_price_minor) * 100);
}

// END OF FILE
