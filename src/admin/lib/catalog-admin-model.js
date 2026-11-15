// @path: src/admin/lib/catalog-admin-model.js
/**
 * catalog-admin-model.js (PLAN_P8-A 005): form checks and display helpers for categories and collections.
 * Pure functions. The database repeats every rule (CHECK constraints, depth trigger); these give clear messages first.
 * "Archive" = hidden from the storefront (is_active = false). "Delete" = soft delete (deleted_at), only when unused.
 */
import { canSetParent } from './category-tree.js';
import { ALIAS_COLLECTION_SLUGS, slugError, slugify } from './slug.js';

export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 2000;
export const META_TITLE_MAX = 160;
export const META_DESCRIPTION_MAX = 320;
export const COLLECTION_TYPES = ['manual', 'auto_new', 'auto_sale'];
export const COLLECTION_TYPE_LABELS = {
  manual: 'Hand-picked products',
  auto_new: 'Automatic: new arrivals',
  auto_sale: 'Automatic: products on sale',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const text = (v) => (typeof v === 'string' ? v.trim() : '');
const orNull = (v) => (text(v) === '' ? null : text(v));

export function isAliasSlug(slug) {
  return ALIAS_COLLECTION_SLUGS.includes(slug);
}

function commonChecks(input, errors, takenSlugs) {
  const name = text(input.name);
  if (!name) errors.name = 'Enter a name.';
  else if (name.length > NAME_MAX) errors.name = `Use at most ${NAME_MAX} characters.`;
  const slug = text(input.slug) || slugify(name);
  const slugProblem = slugError(slug);
  if (slugProblem) errors.slug = slugProblem;
  else if ((takenSlugs || []).includes(slug)) errors.slug = 'Another item already uses this web address name.';
  const description = orNull(input.description);
  if (description && description.length > DESCRIPTION_MAX) errors.description = `Use at most ${DESCRIPTION_MAX} characters.`;
  const metaTitle = orNull(input.meta_title);
  if (metaTitle && metaTitle.length > META_TITLE_MAX) errors.meta_title = `Use at most ${META_TITLE_MAX} characters.`;
  const metaDescription = orNull(input.meta_description);
  if (metaDescription && metaDescription.length > META_DESCRIPTION_MAX) errors.meta_description = `Use at most ${META_DESCRIPTION_MAX} characters.`;
  const imagePath = orNull(input.image_path);
  if (imagePath && (imagePath.length > 500 || /^[a-z]+:/i.test(imagePath) || imagePath.includes('..'))) errors.image_path = 'Choose the image again.';
  return { name, slug, description, metaTitle, metaDescription, imagePath };
}

/**
 * @param {object} input form values
 * @param {{ rows?: object[], id?: string, takenSlugs?: string[] }} [ctx] rows = all categories (for the parent rule); takenSlugs = slugs of OTHER categories
 * @returns {{ ok: boolean, value?: object, errors: Record<string,string> }}
 */
export function validateCategory(input = {}, ctx = {}) {
  const errors = {};
  const c = commonChecks(input, errors, ctx.takenSlugs);
  const parentId = orNull(input.parent_id);
  if (parentId) {
    if (!UUID.test(parentId)) errors.parent_id = 'Choose a parent from the list.';
    else {
      const verdict = canSetParent(ctx.rows || [], ctx.id, parentId);
      if (!verdict.ok) errors.parent_id = verdict.reason;
    }
  }
  const sizeGuide = orNull(input.size_guide_id);
  if (sizeGuide && !UUID.test(sizeGuide)) errors.size_guide_id = 'Choose a size guide from the list.';
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    errors,
    value: {
      name: c.name, slug: c.slug, parent_id: parentId, description: c.description, image_path: c.imagePath,
      size_guide_id: sizeGuide, meta_title: c.metaTitle, meta_description: c.metaDescription,
      is_active: input.is_active !== false,
    },
  };
}

/**
 * @param {object} input form values
 * @param {{ existingSlug?: string, takenSlugs?: string[] }} [ctx] existingSlug = the slug saved now (alias slugs cannot change)
 */
export function validateCollection(input = {}, ctx = {}) {
  const errors = {};
  const c = commonChecks(input, errors, ctx.takenSlugs);
  if (ctx.existingSlug && isAliasSlug(ctx.existingSlug) && c.slug !== ctx.existingSlug) {
    errors.slug = 'This web address is used by a storefront page and cannot change.';
  }
  const type = text(input.type) || 'manual';
  if (!COLLECTION_TYPES.includes(type)) errors.type = 'Choose a type.';
  let publishAt = null;
  const rawPublish = text(input.publish_at);
  if (rawPublish) {
    const d = new Date(rawPublish);
    if (Number.isNaN(d.getTime())) errors.publish_at = 'Enter a valid date and time.';
    else publishAt = d.toISOString();
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    errors,
    value: {
      name: c.name, slug: c.slug, description: c.description, image_path: c.imagePath, type,
      publish_at: publishAt, is_active: input.is_active !== false,
      meta_title: c.metaTitle, meta_description: c.metaDescription,
    },
  };
}

/** @returns {'deleted'|'hidden'|'scheduled'|'live'} */
export function visibilityOf(row, now = new Date()) {
  if (row.deleted_at) return 'deleted';
  if (row.is_active === false) return 'hidden';
  if (row.publish_at && new Date(row.publish_at) > now) return 'scheduled';
  return 'live';
}
export const VISIBILITY_LABELS = { deleted: 'Deleted', hidden: 'Archived (hidden)', scheduled: 'Scheduled', live: 'Live' };

/** What blocks a delete? usage = { products, children }. @returns {string} message or '' when deleting is allowed */
export function deleteBlocker(usage = {}, kind = 'category') {
  if ((usage.children || 0) > 0) return 'This category has sub-categories. Move or delete them first.';
  if ((usage.products || 0) > 0) {
    const n = usage.products;
    return `${n} product${n === 1 ? ' uses' : 's use'} this ${kind}. Archive it instead, or remove the products from it first.`;
  }
  return '';
}

// END OF FILE
