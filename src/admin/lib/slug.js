// @path: src/admin/lib/slug.js
/**
 * slug.js (PLAN_P8-A 001): make and check slugs for categories and collections.
 * Same rule as the database: lowercase letters and digits, single hyphens between words.
 */
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SLUG_MAX = 80;
/** Collection slugs the storefront routes depend on (CONTRACTS: aliases /new-arrivals, /sale, /trending, /featured). */
export const ALIAS_COLLECTION_SLUGS = ['new-arrivals', 'sale', 'trending', 'featured'];

/** "Men's Shirts & Tees" -> "mens-shirts-tees" */
export function slugify(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
}

export function isValidSlug(slug) {
  return typeof slug === 'string' && slug.length > 0 && slug.length <= SLUG_MAX && SLUG_PATTERN.test(slug);
}

/** @returns {string} an error message, or '' when the slug is fine */
export function slugError(slug) {
  if (!slug) return 'Enter a web address name (slug).';
  if (slug.length > SLUG_MAX) return `Use at most ${SLUG_MAX} characters.`;
  if (!SLUG_PATTERN.test(slug)) return 'Use only lowercase letters, numbers and single hyphens.';
  return '';
}

/** A slug that is not in `taken`: "shirts" -> "shirts-2" -> "shirts-3". */
export function uniqueSlug(base, taken = []) {
  const used = new Set(taken);
  const start = slugify(base) || 'item';
  if (!used.has(start)) return start;
  let n = 2;
  while (used.has(`${start.slice(0, SLUG_MAX - 4)}-${n}`)) n += 1;
  return `${start.slice(0, SLUG_MAX - 4)}-${n}`;
}

// END OF FILE
