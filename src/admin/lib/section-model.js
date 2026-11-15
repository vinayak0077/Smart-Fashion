// @path: src/admin/lib/section-model.js
// Pure rules for homepage sections, promotional banners and announcement bars. No network, no page code.
// Only the five section types the storefront draws (src/components/home-sections.js) are allowed, and each type only gets the
// settings that type reads, so staff cannot break the home page. The browser only checks and explains; the database repeats the rules.
// Tables: homepage_sections (type, config jsonb, sort_order, status, publish_at), banners (placement, title, image_path, alt_text,
// link_url, status, publish_at, unpublish_at, sort_order), announcement_bars (message, link_url, is_active, starts_at, ends_at, sort_order).
// These three tables have no version column: the page sends the updated_at time (microseconds) as the version, like Reviews.

import { checkImage, checkImagePath, checkLink, checkPublishTime, checkText } from './content-model.js';

export const SECTION_TYPES = Object.freeze(['hero', 'exploring', 'featured_collection', 'banner', 'new_arrivals']);

export const SECTION_TYPE_LABELS = Object.freeze({
  hero: 'Hero (top of the home page)',
  exploring: 'Exploring (editorial strip)',
  featured_collection: 'Featured collection',
  banner: 'Banner (picture and text)',
  new_arrivals: 'New arrivals',
});

/** Settings each type reads (the same names home-sections.js reads). Anything else is never saved. */
export const SECTION_FIELDS = Object.freeze({
  hero: ['heading', 'subheading', 'cta'],
  exploring: ['heading', 'limit'],
  featured_collection: ['slug', 'heading', 'limit'],
  banner: ['heading', 'text', 'image', 'cta'],
  new_arrivals: ['heading', 'limit'],
});

export const LIMIT_MAX = Object.freeze({ exploring: 8, featured_collection: 12, new_arrivals: 12 });
export const HEADING_MAX = 120;
export const TEXT_MAX = 300;
export const BUTTON_LABEL_MAX = 40;
export const BAR_MESSAGE_MAX = 300;
export const BANNER_TITLE_MAX = 160;
export const ALT_MAX = 160;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PLACEMENT = /^[a-z][a-z0-9_]{1,39}$/;

export function sectionTypeLabel(type) {
  return SECTION_TYPE_LABELS[type] || 'Not drawn by the shop';
}

export function cleanType(v) {
  return SECTION_TYPES.includes(v) ? v : null;
}

/** Which settings the form should show for a type. Unknown type -> an empty list. */
export function fieldsFor(type) {
  return SECTION_FIELDS[type] ? [...SECTION_FIELDS[type]] : [];
}

/** True when the shop can draw this type (old demo rows use other type names and are shown as "Not drawn by the shop"). */
export function isDrawnByShop(type) {
  return SECTION_TYPES.includes(type);
}

/** Plain-words state of an on/off window: "Switched off", "Starts later", "Ended", "On now". */
export function windowWords(row, now = Date.now()) {
  const r = row || {};
  if (r.is_active === false) return 'Switched off';
  const s = r.starts_at ? new Date(r.starts_at).getTime() : null;
  const e = r.ends_at ? new Date(r.ends_at).getTime() : null;
  if (s !== null && Number.isFinite(s) && s > now) return 'Starts later';
  if (e !== null && Number.isFinite(e) && e <= now) return 'Ended';
  return 'On now';
}

/** The settings of a stored section as the text values the form shows. */
export function formFromSection(row) {
  const c = row && row.config && typeof row.config === 'object' && !Array.isArray(row.config) ? row.config : {};
  const s = (v) => (typeof v === 'string' ? v : '');
  return {
    type: cleanType(row?.type) || 'hero',
    heading: s(c.heading),
    subheading: s(c.subheading),
    text: s(c.text),
    slug: s(c.slug),
    limit: Number.isInteger(c.limit) ? String(c.limit) : '',
    image_url: s(c.image_url),
    image_alt: s(c.image_alt),
    cta_label: s(c.cta_label),
    cta_url: s(c.cta_url),
  };
}

function ctaCheck(f, errors, config) {
  const label = checkText(f.cta_label, { label: 'The button text', min: 0, max: BUTTON_LABEL_MAX });
  const link = checkLink(f.cta_url, { label: 'The button link' });
  if (!label.ok) errors.cta_label = label.error;
  if (!link.ok) errors.cta_url = link.error;
  if (label.ok && link.ok) {
    if ((label.value === '') !== (link.value === '')) errors[label.value === '' ? 'cta_label' : 'cta_url'] = 'Fill in both the button text and its link, or leave both empty.';
    else if (label.value !== '') {
      config.cta_label = label.value;
      config.cta_url = link.value;
    }
  }
}

/**
 * Check a homepage section form. `existing` is the stored config, so settings the form does not edit
 * (for example the hero pictures) are kept as they are. Returns { ok, value, errors }; value = { type, config }.
 */
export function validateSection(form, existing = null) {
  const f = form || {};
  const errors = {};
  const type = cleanType(f.type);
  if (!type) return { ok: false, value: null, errors: { type: 'Choose a section type.' } };
  const fields = SECTION_FIELDS[type];
  const config = {};
  if (type === 'hero' && existing && typeof existing.images === 'object' && existing.images !== null && !Array.isArray(existing.images)) config.images = existing.images;

  const addText = (key, label, max, min = 0) => {
    const c = checkText(f[key], { label, min, max });
    if (!c.ok) errors[key] = c.error;
    else if (c.value !== '') config[key] = c.value;
  };

  if (fields.includes('heading')) addText('heading', 'The heading', HEADING_MAX, type === 'banner' ? 0 : 0);
  if (fields.includes('subheading')) addText('subheading', 'The supporting text', TEXT_MAX);
  if (fields.includes('text')) addText('text', 'The text', TEXT_MAX);

  if (fields.includes('slug')) {
    const slug = String(f.slug ?? '').trim().toLowerCase();
    if (!SLUG.test(slug)) errors.slug = 'Choose a collection.';
    else config.slug = slug;
  }

  if (fields.includes('limit')) {
    const t = String(f.limit ?? '').trim();
    const max = LIMIT_MAX[type];
    if (t !== '') {
      const n = Number(t);
      if (!/^\d{1,2}$/.test(t) || n < 1 || n > max) errors.limit = `Use a whole number from 1 to ${max}, or leave it empty.`;
      else config.limit = n;
    }
  }

  if (fields.includes('image')) {
    const image = checkImage(f.image_url, { label: 'The picture' });
    if (!image.ok) errors.image_url = image.error;
    else if (image.value !== '') {
      config.image_url = image.value;
      const alt = checkText(f.image_alt, { label: 'The picture description', min: 0, max: ALT_MAX });
      if (!alt.ok) errors.image_alt = alt.error;
      else if (alt.value === '') errors.image_alt = 'Describe the picture in a few words (for screen readers).';
      else config.image_alt = alt.value;
    }
  }

  if (fields.includes('cta')) ctaCheck(f, errors, config);

  if (type === 'banner' && !config.image_url && !config.heading && !errors.heading && !errors.image_url) {
    errors.heading = 'A banner needs a heading or a picture.';
  }

  const ok = Object.keys(errors).length === 0;
  return { ok, value: ok ? { type, config } : null, errors };
}

/** Check a promotional banner form: { placement, title, image_path, alt_text, link_url, publish_at, unpublish_at }. */
export function validateBanner(form) {
  const f = form || {};
  const errors = {};
  const placement = String(f.placement ?? '').trim().toLowerCase();
  if (!PLACEMENT.test(placement)) errors.placement = 'Use small letters, numbers and underscores, for example home_promo.';
  const title = checkText(f.title, { label: 'The title', min: 0, max: BANNER_TITLE_MAX });
  if (!title.ok) errors.title = title.error;
  const image = checkImagePath(f.image_path, { label: 'The picture' });
  if (!image.ok) errors.image_path = image.error;
  const alt = checkText(f.alt_text, { label: 'The picture description', min: 0, max: ALT_MAX });
  if (!alt.ok) errors.alt_text = alt.error;
  else if (image.ok && image.value !== '' && alt.value === '') errors.alt_text = 'Describe the picture in a few words (for screen readers).';
  const link = checkLink(f.link_url, { label: 'The link' });
  if (!link.ok) errors.link_url = link.error;
  if (image.ok && image.value === '' && title.ok && title.value === '') errors.title = 'A banner needs a title or a picture.';
  const start = checkPublishTime(f.publish_at);
  const end = checkPublishTime(f.unpublish_at);
  if (!start.ok) errors.publish_at = start.error;
  if (!end.ok) errors.unpublish_at = end.error;
  if (start.ok && end.ok && start.iso && end.iso && end.iso <= start.iso) errors.unpublish_at = 'The end must be after the start.';
  const ok = Object.keys(errors).length === 0;
  return {
    ok,
    value: ok ? { placement, title: title.value, image_path: image.value, alt_text: alt.value, link_url: link.value, publish_at: start.iso, unpublish_at: end.iso } : null,
    errors,
  };
}

/** Check an announcement bar form: { message, link_url, is_active, starts_at, ends_at }. */
export function validateBar(form) {
  const f = form || {};
  const errors = {};
  const message = checkText(f.message, { label: 'The message', min: 1, max: BAR_MESSAGE_MAX });
  if (!message.ok) errors.message = message.error;
  const link = checkLink(f.link_url, { label: 'The link' });
  if (!link.ok) errors.link_url = link.error;
  const start = checkPublishTime(f.starts_at);
  const end = checkPublishTime(f.ends_at);
  if (!start.ok) errors.starts_at = start.error;
  if (!end.ok) errors.ends_at = end.error;
  if (start.ok && end.ok && start.iso && end.iso && end.iso <= start.iso) errors.ends_at = 'The end must be after the start.';
  const ok = Object.keys(errors).length === 0;
  return { ok, value: ok ? { message: message.value, link_url: link.value, is_active: f.is_active !== false, starts_at: start.iso, ends_at: end.iso } : null, errors };
}

/**
 * Move one item up or down in a list of ids. Returns the new id order (a new array); a move off either end changes nothing.
 * @param {string[]} ids @param {string} id @param {-1|1} direction
 */
export function moveInOrder(ids, id, direction) {
  const list = Array.isArray(ids) ? [...ids] : [];
  const from = list.indexOf(id);
  const to = from + (direction === -1 ? -1 : 1);
  if (from < 0 || to < 0 || to >= list.length) return list;
  [list[from], list[to]] = [list[to], list[from]];
  return list;
}
// END OF FILE
