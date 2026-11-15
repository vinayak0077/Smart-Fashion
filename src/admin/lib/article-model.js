// @path: src/admin/lib/article-model.js
// Pure form rules for editorial articles and content pages (About, Shipping, Returns, Privacy, Terms ...).
// Bodies are Markdown text only (D14); this file never builds HTML. The storefront renders the Markdown through the parser
// and the sanitiser (contentService), and the admin preview uses that same path. The database repeats every rule.
// Fields match migration 20261031001000_content.sql: articles (slug, title, excerpt, body_md, cover_image_path, cover_alt, label,
// featured_rank, seo_title, seo_description, publish_at) and content_pages (slug, kind policy|info, title, body_md, seo_*, publish_at).

import {
  BODY_MAX,
  checkImagePath,
  checkPublishTime,
  checkSlug,
  checkText,
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_MAX,
  SUMMARY_MAX,
  TITLE_MAX,
  toLocalInput,
} from './content-model.js';

export const KINDS = Object.freeze(['article', 'page']);
export const PAGE_KINDS = Object.freeze(['policy', 'info']);
export const PAGE_KIND_LABELS = Object.freeze({ policy: 'Policy (shipping, returns, privacy ...)', info: 'Information (about, contact ...)' });
export const ARTICLE_LABELS = Object.freeze(['', 'NEW', 'TRENDING', 'EDITORS_PICK']);
export const ARTICLE_LABEL_TEXT = Object.freeze({ '': 'No label', NEW: 'New', TRENDING: 'Trending', EDITORS_PICK: "Editor's pick" });
export const ALT_MAX = 160;
export const BODY_MIN = 20;
export const FEATURED_RANK_MAX = 999;

/** Roughly how many minutes the body takes to read. */
export function readingMinutes(markdown) {
  const words = String(markdown ?? '').trim().split(/\s+/).filter(Boolean).length;
  return words === 0 ? 0 : Math.max(1, Math.round(words / 200));
}

/** Markdown that tries to smuggle in script or raw HTML is refused before saving (D14). The sanitiser also strips it when shown. */
export function unsafeMarkdownReason(markdown) {
  const text = String(markdown ?? '');
  if (/<\s*\/?\s*(script|style|iframe|object|embed|form|link|meta|base)\b/i.test(text)) return 'Remove the HTML tags. Only Markdown is allowed.';
  if (/\bon[a-z]+\s*=\s*["']/i.test(text)) return 'Remove the HTML attributes. Only Markdown is allowed.';
  if (/\]\(\s*(javascript|data|vbscript):/i.test(text)) return 'A link in the text uses an unsafe address. Use "/" or "https://" links only.';
  return null;
}

/** The empty form for a new item. */
export function emptyForm(kind = 'article') {
  return {
    kind,
    page_kind: 'info',
    title: '',
    slug: '',
    excerpt: '',
    body_md: '',
    cover_image_path: '',
    cover_alt: '',
    label: '',
    featured_rank: '',
    seo_title: '',
    seo_description: '',
    publish_at: '',
  };
}

/** A stored row to the text values the form shows. */
export function formFromRow(row, kind = 'article') {
  if (!row) return emptyForm(kind);
  return {
    kind,
    page_kind: PAGE_KINDS.includes(row.kind) ? row.kind : 'info',
    title: row.title ?? '',
    slug: row.slug ?? '',
    excerpt: row.excerpt ?? '',
    body_md: row.body_md ?? '',
    cover_image_path: row.cover_image_path ?? '',
    cover_alt: row.cover_alt ?? '',
    label: ARTICLE_LABELS.includes(row.label) ? row.label ?? '' : '',
    featured_rank: row.featured_rank === null || row.featured_rank === undefined ? '' : String(row.featured_rank),
    seo_title: row.seo_title ?? '',
    seo_description: row.seo_description ?? '',
    publish_at: toLocalInput(row.publish_at),
  };
}

/**
 * Check the whole form. Returns { ok, value, errors }; value holds clean values for the database
 * (publish_at as a UTC ISO text or null, featured_rank as a number or null). Pages have no excerpt, cover, label or rank.
 */
export function validateArticleForm(form) {
  const f = form || {};
  const kind = KINDS.includes(f.kind) ? f.kind : 'article';
  const errors = {};
  const value = { kind };

  const title = checkText(f.title, { label: 'The title', min: 1, max: TITLE_MAX });
  if (!title.ok) errors.title = title.error;
  value.title = title.value;

  const slug = checkSlug(f.slug);
  if (!slug.ok) errors.slug = slug.error;
  value.slug = slug.value;

  const body = String(f.body_md ?? '').replace(/\r\n/g, '\n').trim();
  if (body.length < BODY_MIN) errors.body_md = `Write at least ${BODY_MIN} characters of text.`;
  else if (body.length > BODY_MAX) errors.body_md = `Keep the text under ${BODY_MAX} characters.`;
  else {
    const unsafe = unsafeMarkdownReason(body);
    if (unsafe) errors.body_md = unsafe;
  }
  value.body_md = body;

  const seoTitle = checkText(f.seo_title, { label: 'The search title', min: 0, max: SEO_TITLE_MAX });
  if (!seoTitle.ok) errors.seo_title = seoTitle.error;
  value.seo_title = seoTitle.value;
  const seoDescription = checkText(f.seo_description, { label: 'The search description', min: 0, max: SEO_DESCRIPTION_MAX });
  if (!seoDescription.ok) errors.seo_description = seoDescription.error;
  value.seo_description = seoDescription.value;

  const when = checkPublishTime(f.publish_at);
  if (!when.ok) errors.publish_at = when.error;
  value.publish_at = when.iso;

  if (kind === 'page') {
    value.page_kind = PAGE_KINDS.includes(f.page_kind) ? f.page_kind : 'info';
  } else {
    const excerpt = checkText(f.excerpt, { label: 'The summary', min: 1, max: SUMMARY_MAX });
    if (!excerpt.ok) errors.excerpt = excerpt.error;
    value.excerpt = excerpt.value;

    const image = checkImagePath(f.cover_image_path, { label: 'The cover picture' });
    if (!image.ok) errors.cover_image_path = image.error;
    value.cover_image_path = image.value;
    const alt = checkText(f.cover_alt, { label: 'The picture description', min: 0, max: ALT_MAX });
    if (!alt.ok) errors.cover_alt = alt.error;
    else if (image.ok && image.value !== '' && alt.value === '') errors.cover_alt = 'Describe the picture in a few words (for screen readers).';
    value.cover_alt = alt.value;

    const label = String(f.label ?? '');
    if (!ARTICLE_LABELS.includes(label)) errors.label = 'Choose a label from the list.';
    value.label = label === '' ? null : label;

    const rankText = String(f.featured_rank ?? '').trim();
    if (rankText === '') value.featured_rank = null;
    else if (!/^\d{1,3}$/.test(rankText)) errors.featured_rank = `Use a whole number from 0 to ${FEATURED_RANK_MAX}, or leave it empty.`;
    else value.featured_rank = Number(rankText);
  }

  const ok = Object.keys(errors).length === 0;
  return { ok, value: ok ? value : null, errors };
}
// END OF FILE
