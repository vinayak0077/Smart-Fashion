// @path: src/services/admin-content-service.js
/**
 * adminContentService (PLAN_P8_content 009): content management for the admin (permission content.manage, checked by the database).
 * Pages call only this service. The forms are checked with article-model.js and section-model.js; the database repeats every rule.
 * `kind` is one of: article | page | section | banner | announcement.
 *   list(kind, query)       -> { total, counts, rows }   query = { search, filter, sort: { field, direction }, page, pageSize }
 *   get(kind, id)           -> the item in full (with its version) or null
 *   saveArticle({ id?, form, expectedVersion? })  -> { id, kind, created, version, publishAt }   (publishAt = the wanted publish time, ISO or null;
 *                              saving never changes the state: call setState to publish or schedule)
 *   savePage({ id?, form, expectedVersion? })     -> same shape
 *   saveSection({ id?, form, existingConfig?, expectedVersion? }) -> same shape (existingConfig keeps settings the form does not edit)
 *   saveBanner({ id?, form, expectedVersion? })   -> same shape (a banner has no future start: only articles can be scheduled)
 *   saveBar({ id?, form, expectedVersion? })      -> same shape (announcement bar)
 *   setState({ kind, id, to, publishAt?, expectedVersion? }) -> { id, kind, from_status, status, changed, scheduled, version }
 *   setActive({ id, active, expectedVersion? })   -> announcement bar on or off
 *   reorder({ kind, ids })  -> { kind, count }    sections, banners or announcement bars, ids in the wanted order
 *   remove({ kind, id, expectedVersion? })        -> { id, kind, deleted }
 * Every save throws VALIDATION_FAILED with details.errors = { field: message } when the form is not right.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';
import { sanitizeSearch } from '../admin/lib/audit-model.js';
import { validateArticleForm } from '../admin/lib/article-model.js';
import { checkPublishTime } from '../admin/lib/content-model.js';
import { validateBanner, validateBar, validateSection } from '../admin/lib/section-model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KINDS = Object.freeze(['article', 'page', 'section', 'banner', 'announcement']);
const STATES = Object.freeze(['draft', 'published', 'archived']);
const ORDERABLE = Object.freeze(['section', 'banner', 'announcement']);
const FILTERS = Object.freeze(['all', 'draft', 'published', 'archived', 'scheduled', 'active', 'inactive']);
const SORT_FIELDS = Object.freeze(['updated_at', 'title', 'status', 'publish_at', 'sort_order']);

function fail(errors, message) {
  const first = message || Object.values(errors || {})[0] || 'Please check what you typed.';
  throw new AppError('VALIDATION_FAILED', first, { errors: errors || {} });
}

function requireKind(kind, allowed = KINDS) {
  if (!allowed.includes(kind)) fail({}, 'Choose what kind of content this is.');
}

function requireId(id, required = true) {
  if (id === null || id === undefined || id === '') {
    if (required) fail({}, 'Choose an item first.');
    return null;
  }
  if (!UUID.test(id)) fail({}, 'Choose an item first.');
  return id;
}

function requireVersion(expectedVersion) {
  if (expectedVersion !== null && expectedVersion !== undefined && !Number.isInteger(expectedVersion)) {
    fail({}, 'Reload the item before saving it.');
  }
  return expectedVersion ?? null;
}

function cleanQuery(query = {}) {
  const filter = query.filter ?? query.filters?.status ?? query.filters?.filter;
  const field = query.sort?.field ?? query.sortBy;
  const direction = query.sort?.direction ?? query.sortDir;
  return {
    search: sanitizeSearch(query.search || ''),
    filter: FILTERS.includes(filter) ? filter : 'all',
    sort: { field: SORT_FIELDS.includes(field) ? field : 'updated_at', direction: direction === 'asc' ? 'asc' : 'desc' },
    page: query.page,
    pageSize: query.pageSize,
  };
}

async function save(kind, id, data, expectedVersion, publishAt = null) {
  const result = await getRepos().auth.saveAdminContent({ kind, id, data, expectedVersion });
  return { ...result, publishAt };
}

export const adminContentService = {
  async list(kind, query = {}) {
    requireKind(kind);
    return getRepos().auth.listAdminContent(kind, cleanQuery(query));
  },

  async get(kind, id) {
    requireKind(kind);
    requireId(id);
    return getRepos().auth.getAdminContent(kind, id);
  },

  async saveArticle({ id = null, form, expectedVersion = null } = {}) {
    requireId(id, false);
    const version = requireVersion(expectedVersion);
    const check = validateArticleForm({ ...form, kind: 'article' });
    if (!check.ok) fail(check.errors);
    const v = check.value;
    const data = {
      slug: v.slug,
      title: v.title,
      excerpt: v.excerpt,
      body_md: v.body_md,
      cover_image_path: v.cover_image_path || null,
      cover_alt: v.cover_alt || null,
      label: v.label,
      featured_rank: v.featured_rank,
      seo_title: v.seo_title || null,
      seo_description: v.seo_description || null,
    };
    return save('article', id, data, version, v.publish_at);
  },

  async savePage({ id = null, form, expectedVersion = null } = {}) {
    requireId(id, false);
    const version = requireVersion(expectedVersion);
    const check = validateArticleForm({ ...form, kind: 'page' });
    if (!check.ok) fail(check.errors);
    const v = check.value;
    const data = {
      slug: v.slug,
      kind: v.page_kind,
      title: v.title,
      body_md: v.body_md,
      seo_title: v.seo_title || null,
      seo_description: v.seo_description || null,
    };
    return save('page', id, data, version, v.publish_at);
  },

  async saveSection({ id = null, form, existingConfig = null, expectedVersion = null } = {}) {
    requireId(id, false);
    const version = requireVersion(expectedVersion);
    const check = validateSection(form, existingConfig);
    if (!check.ok) fail(check.errors);
    return save('section', id, { type: check.value.type, config: check.value.config }, version);
  },

  async saveBanner({ id = null, form, expectedVersion = null } = {}) {
    requireId(id, false);
    const version = requireVersion(expectedVersion);
    const check = validateBanner(form);
    if (!check.ok) fail(check.errors);
    const v = check.value;
    if (v.publish_at) fail({ publish_at: 'Only articles can start later. Leave the start empty and use the end time.' });
    const data = {
      placement: v.placement,
      title: v.title || null,
      image_path: v.image_path || null,
      alt_text: v.alt_text || null,
      link_url: v.link_url || null,
      unpublish_at: v.unpublish_at,
    };
    return save('banner', id, data, version);
  },

  async saveBar({ id = null, form, expectedVersion = null } = {}) {
    requireId(id, false);
    const version = requireVersion(expectedVersion);
    const check = validateBar(form);
    if (!check.ok) fail(check.errors);
    const v = check.value;
    const data = {
      message: v.message,
      link_url: v.link_url || null,
      is_active: v.is_active,
      starts_at: v.starts_at,
      ends_at: v.ends_at,
    };
    return save('announcement', id, data, version);
  },

  async setState({ kind, id, to, publishAt = null, expectedVersion = null } = {}) {
    requireKind(kind, ['article', 'page', 'section', 'banner']);
    requireId(id);
    if (!STATES.includes(to)) fail({}, 'Choose draft, published or archived.');
    const version = requireVersion(expectedVersion);
    let iso = null;
    if (publishAt) {
      if (kind !== 'article') fail({}, 'Only articles can be scheduled.');
      if (to !== 'published') fail({}, 'A publish time only goes with publishing.');
      const when = checkPublishTime(publishAt);
      if (!when.ok) fail({ publish_at: when.error });
      iso = when.iso;
    }
    return getRepos().auth.setAdminContentState({ kind, id, to, publishAt: iso, expectedVersion: version });
  },

  async setActive({ id, active, expectedVersion = null } = {}) {
    requireId(id);
    const version = requireVersion(expectedVersion);
    return getRepos().auth.setAdminAnnouncementActive({ id, active: Boolean(active), expectedVersion: version });
  },

  async reorder({ kind, ids } = {}) {
    requireKind(kind, ORDERABLE);
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || new Set(ids).size !== ids.length || !ids.every((x) => UUID.test(x))) {
      fail({}, 'The new order is not valid. Reload the list and try again.');
    }
    return getRepos().auth.reorderAdminContent({ kind, ids });
  },

  async remove({ kind, id, expectedVersion = null } = {}) {
    requireKind(kind);
    requireId(id);
    return getRepos().auth.deleteAdminContent({ kind, id, expectedVersion: requireVersion(expectedVersion) });
  },
};

// END OF FILE
