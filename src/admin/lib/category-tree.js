// @path: src/admin/lib/category-tree.js
/**
 * category-tree.js (PLAN_P8-A 003): pure helpers for two-level trees (categories, navigation items).
 * Rows look like { id, parent_id, sort_order, <labelKey> }. The database trigger is the real guard;
 * these checks give the person a clear message before they save.
 */
export const MAX_LEVELS = 2;

function byOrder(labelKey) {
  return (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a[labelKey] ?? '').localeCompare(String(b[labelKey] ?? ''));
}

/**
 * @returns {Array<object & { children: object[] }>} top-level rows with their children, both sorted.
 * A row whose parent is missing is shown at the top level (nothing disappears).
 */
export function buildTree(rows, labelKey = 'name') {
  const list = Array.isArray(rows) ? rows : [];
  const ids = new Set(list.map((row) => row.id));
  const sorter = byOrder(labelKey);
  const roots = [];
  const kids = new Map();
  for (const row of list) {
    if (row.parent_id && ids.has(row.parent_id) && row.parent_id !== row.id) {
      if (!kids.has(row.parent_id)) kids.set(row.parent_id, []);
      kids.get(row.parent_id).push(row);
    } else roots.push(row);
  }
  return roots.sort(sorter).map((root) => ({ ...root, children: (kids.get(root.id) || []).sort(sorter).map((c) => ({ ...c, children: [] })) }));
}

export function childrenOf(rows, id) {
  return (rows || []).filter((row) => row.parent_id === id);
}

/**
 * Can `id` get `parentId` as its parent? (null parent = make it top-level.)
 * @returns {{ ok: boolean, reason: string }}
 */
export function canSetParent(rows, id, parentId) {
  const list = rows || [];
  if (!parentId) return { ok: true, reason: '' };
  if (parentId === id) return { ok: false, reason: 'An item cannot be its own parent.' };
  const parent = list.find((row) => row.id === parentId);
  if (!parent) return { ok: false, reason: 'The chosen parent was not found.' };
  if (parent.parent_id) return { ok: false, reason: `Only ${MAX_LEVELS} levels are allowed: pick a top-level parent.` };
  if (id && childrenOf(list, id).length > 0) return { ok: false, reason: 'This item has children, so it cannot become a child itself.' };
  return { ok: true, reason: '' };
}

/** Parents that `id` may choose: top-level rows other than itself, and none at all if it has children. */
export function parentChoices(rows, id) {
  const list = rows || [];
  if (id && childrenOf(list, id).length > 0) return [];
  return list.filter((row) => !row.parent_id && row.id !== id);
}

/** Move one id inside an array of ids. Returns a new array (the input is not changed). */
export function moveId(ids, fromIndex, toIndex) {
  const out = [...ids];
  if (fromIndex < 0 || fromIndex >= out.length) return out;
  const target = Math.min(Math.max(toIndex, 0), out.length - 1);
  const [item] = out.splice(fromIndex, 1);
  out.splice(target, 0, item);
  return out;
}

/** ['a','b'] -> [{ id:'a', sort_order:0 }, { id:'b', sort_order:1 }] for the reorder function. */
export function toSortOrders(ids) {
  return ids.map((id, index) => ({ id, sort_order: index }));
}

// END OF FILE
