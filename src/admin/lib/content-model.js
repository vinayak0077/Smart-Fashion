// @path: src/admin/lib/content-model.js
// Pure rules shared by the admin Content pages (articles, content pages, homepage sections, banners, announcement bars).
// No network, no page code. The browser only checks and explains; the database repeats every rule (content.manage,
// version check, allowed move) and writes the audit entry. No user HTML or JavaScript is ever published (D14).
// Column names match migration 20261031001000_content.sql: status, publish_at, slug, title, excerpt, body_md,
// cover_image_path, cover_alt, label, featured_rank, seo_title, seo_description, version (articles, content_pages).

export const CONTENT_STATES = Object.freeze(['draft', 'published', 'archived']);

export const CONTENT_STATE_LABELS = Object.freeze({
  draft: 'Draft',
  published: 'Published',
  scheduled: 'Scheduled',
  archived: 'Archived',
});

export const CONTENT_FILTERS = Object.freeze(['all', 'draft', 'published', 'scheduled', 'archived']);

export const CONTENT_FILTER_LABELS = Object.freeze({
  all: 'All',
  draft: 'Drafts',
  published: 'Published',
  scheduled: 'Scheduled',
  archived: 'Archived',
});

export const MOVE_LABELS = Object.freeze({
  published: 'Publish',
  draft: 'Unpublish (back to draft)',
  archived: 'Archive',
});

export const TITLE_MAX = 200;
export const SUMMARY_MAX = 400;
export const BODY_MAX = 60000;
export const LINK_MAX = 500;
export const SEO_TITLE_MAX = 160;
export const SEO_DESCRIPTION_MAX = 320;

const MOVES = Object.freeze({
  draft: ['published', 'archived'],
  published: ['draft', 'archived'],
  archived: ['draft'],
});

export function cleanState(v) {
  return CONTENT_STATES.includes(v) ? v : 'draft';
}

export function cleanFilter(v) {
  return CONTENT_FILTERS.includes(v) ? v : 'all';
}

/** The states an item may be moved to from its current stored state. Unknown state -> none. */
export function allowedMoves(status) {
  return MOVES[status] ? [...MOVES[status]] : [];
}

export function canMove(from, to) {
  return allowedMoves(from).includes(to);
}

function toMs(v) {
  if (v === null || v === undefined || v === '') return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

/**
 * The word shown to staff. "scheduled" is worked out, never stored: a published item whose publish time is still in the future.
 * @param {{ status?: string, publish_at?: string|null }} row
 * @param {number} [now]
 */
export function contentState(row, now = Date.now()) {
  const r = row || {};
  if (r.status === 'archived') return 'archived';
  if (r.status === 'published') {
    const at = toMs(r.publish_at);
    return at !== null && at > now ? 'scheduled' : 'published';
  }
  return 'draft';
}

export function contentStateLabel(state) {
  return CONTENT_STATE_LABELS[state] || 'Unknown';
}

/** Plain words for the publish time ("Goes live on ..."), or an empty text when there is nothing to say. */
export function scheduleWords(row, now = Date.now()) {
  const r = row || {};
  const at = toMs(r.publish_at);
  if (r.status !== 'published' || at === null) return '';
  const when = new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
  return at > now ? `Goes live on ${when} (India time)` : `Live since ${when} (India time)`;
}

function collapse(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

/** A one-line text field. Returns { ok, value, error }. */
export function checkText(text, { label, min = 0, max }) {
  const value = collapse(text);
  if (value.length < min) return { ok: false, value, error: min === 1 ? `${label} is required.` : `${label} needs at least ${min} characters.` };
  if (value.length > max) return { ok: false, value, error: `${label} must be under ${max} characters.` };
  return { ok: true, value, error: null };
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Slug check: small letters, numbers and single hyphens. Returns { ok, value, error }. */
export function checkSlug(text) {
  const value = String(text ?? '').trim().toLowerCase();
  if (value === '') return { ok: false, value, error: 'The address (slug) is required.' };
  if (value.length > 100) return { ok: false, value, error: 'The address (slug) must be under 100 characters.' };
  if (!SLUG.test(value)) return { ok: false, value, error: 'Use small letters, numbers and single hyphens only, for example "spring-style-guide".' };
  return { ok: true, value, error: null };
}

/** Turn a title into a slug suggestion. */
export function slugFromTitle(title) {
  return String(title ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100)
    .replace(/-+$/g, '');
}

/**
 * Link check for buttons, banners and announcement bars. Allowed: a path on this site starting with one "/", or an https address.
 * Refused: javascript:, data:, http:, "//host" and anything with spaces or control characters. Empty is allowed unless required.
 * Returns { ok, value, error, external }.
 */
export function checkLink(text, { required = false, label = 'The link' } = {}) {
  const value = String(text ?? '').trim();
  if (value === '') return required ? { ok: false, value, error: `${label} is required.`, external: false } : { ok: true, value: '', error: null, external: false };
  if (value.length > LINK_MAX) return { ok: false, value, error: `${label} must be under ${LINK_MAX} characters.`, external: false };
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f]/.test(value)) return { ok: false, value, error: `${label} cannot contain spaces.`, external: false };
  if (value.startsWith('/') && !value.startsWith('//')) return { ok: true, value, error: null, external: false };
  if (/^https:\/\/[^/\s]+/i.test(value)) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && url.hostname.includes('.')) return { ok: true, value, error: null, external: true };
    } catch {
      /* falls through to the error below */
    }
  }
  return { ok: false, value, error: `${label} must start with "/" (a page on this site) or "https://".`, external: false };
}

/**
 * Image address check. Allowed: an https address, or a project path starting with one "/" and ending in a picture extension.
 * Returns { ok, value, error }.
 */
export function checkImage(text, { required = false, label = 'The image' } = {}) {
  const value = String(text ?? '').trim();
  if (value === '') return required ? { ok: false, value, error: `${label} is required.` } : { ok: true, value: '', error: null };
  if (value.length > LINK_MAX) return { ok: false, value, error: `${label} address is too long.` };
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f]/.test(value)) return { ok: false, value, error: `${label} address cannot contain spaces.` };
  const picture = /\.(jpe?g|png|webp|avif|gif|svg)(\?.*)?$/i;
  if (value.startsWith('/') && !value.startsWith('//') && picture.test(value)) return { ok: true, value, error: null };
  if (/^https:\/\/[^/\s]+\//i.test(value)) return { ok: true, value, error: null };
  return { ok: false, value, error: `${label} must be an https address or a path such as /brand/hero.jpg.` };
}

/**
 * A picture stored in the public "content-images" bucket: a storage path such as "articles/spring/cover-960.webp".
 * No leading "/", no "..", only small letters, numbers, "/", "-", "_" and "." and a jpg, png or webp ending (SVG is never allowed).
 * Returns { ok, value, error }.
 */
export function checkImagePath(text, { required = false, label = 'The image' } = {}) {
  const value = String(text ?? '').trim();
  if (value === '') return required ? { ok: false, value, error: `${label} is required.` } : { ok: true, value: '', error: null };
  if (value.length > LINK_MAX || value.includes('..') || !/^[A-Za-z0-9][A-Za-z0-9/_.-]*\.(webp|jpe?g|png)$/i.test(value)) {
    return { ok: false, value, error: `${label} must be a stored picture (jpg, png or webp). Use the upload button.` };
  }
  return { ok: true, value, error: null };
}

/**
 * Check a typed publish time (the value of a datetime-local box, India time). Empty means "now".
 * Returns { ok, iso, error }. iso is a UTC ISO text or null.
 */
export function checkPublishTime(text) {
  const value = String(text ?? '').trim();
  if (value === '') return { ok: true, iso: null, error: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return { ok: false, iso: null, error: 'Choose a date and time.' };
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])) - (5 * 60 + 30) * 60 * 1000;
  if (!Number.isFinite(ms)) return { ok: false, iso: null, error: 'Choose a date and time.' };
  return { ok: true, iso: new Date(ms).toISOString(), error: null };
}

/** The reverse of checkPublishTime: an ISO text to the value a datetime-local box wants (India time). */
export function toLocalInput(iso) {
  const ms = toMs(iso);
  if (ms === null) return '';
  const d = new Date(ms + (5 * 60 + 30) * 60 * 1000);
  return d.toISOString().slice(0, 16);
}

export function canManageContent(permissions) {
  return Array.isArray(permissions) && permissions.includes('content.manage');
}
// END OF FILE
