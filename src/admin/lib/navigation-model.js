// @path: src/admin/lib/navigation-model.js
/**
 * navigation-model.js (PLAN_P8-A 007): checks for navigation menu items and the link rule.
 * Same link rule as the database: a same-site path ("/shop") or an https address. Never javascript: or data:.
 * Menus are two levels deep (decision P8-A, logged); menu keys are created by the seed, not here.
 */
import { buildTree, canSetParent } from './category-tree.js';

export const LABEL_MAX = 80;
export const LINK_PATTERN = /^(\/[^/]|\/$|https:\/\/)/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const text = (v) => (typeof v === 'string' ? v.trim() : '');

export function isAllowedLink(url) {
  const value = text(url);
  return value.length > 0 && value.length <= 500 && LINK_PATTERN.test(value) && !/\s/.test(value);
}

/** Same-site links must open in the same tab; only https addresses may open in a new one. */
export function isExternal(url) {
  return text(url).startsWith('https://');
}

/**
 * @param {object} input { label, link_url, open_in_new, parent_id, is_active }
 * @param {{ rows?: object[], id?: string }} [ctx] rows = all items of this menu (for the parent rule)
 * @returns {{ ok: boolean, value?: object, errors: Record<string,string> }}
 */
export function validateNavItem(input = {}, ctx = {}) {
  const errors = {};
  const label = text(input.label);
  if (!label) errors.label = 'Enter the text people will see.';
  else if (label.length > LABEL_MAX) errors.label = `Use at most ${LABEL_MAX} characters.`;
  const link = text(input.link_url);
  if (!link) errors.link_url = 'Enter a link.';
  else if (!isAllowedLink(link)) errors.link_url = 'Use a page on this site (starting with /) or an address starting with https://.';
  const parentId = text(input.parent_id) || null;
  if (parentId) {
    if (!UUID.test(parentId)) errors.parent_id = 'Choose a parent from the list.';
    else {
      const verdict = canSetParent(ctx.rows || [], ctx.id, parentId);
      if (!verdict.ok) errors.parent_id = verdict.reason;
    }
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    errors,
    value: {
      label,
      link_url: link,
      open_in_new: isExternal(link) && input.open_in_new === true,
      parent_id: parentId,
      is_active: input.is_active !== false,
    },
  };
}

/** Items of one menu as a tree sorted like the storefront shows them. */
export function buildMenuTree(items) {
  return buildTree(items, 'label');
}

// END OF FILE
