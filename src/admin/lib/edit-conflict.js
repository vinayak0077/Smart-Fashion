// @path: src/admin/lib/edit-conflict.js
/**
 * edit-conflict.js (PLAN_P7 007): optimistic locking helper for admin edit forms (D35, PART 7 section 19).
 * Products, articles, content pages, coupons and settings carry an integer `version`. The form sends back the
 * version it loaded; the server answers CONFLICT_VERSION when someone else saved first.
 * Pure: the admin page owns the dialog; this file only decides what to show and what to send.
 */
export const CONFLICT_CODE = 'CONFLICT_VERSION';

export function isVersionConflict(error) {
  return error?.code === CONFLICT_CODE || error?.error?.code === CONFLICT_CODE;
}

/** @param {{ id: string, version: number }} record the row as loaded */
export function startEdit(record) {
  if (!record || typeof record.id === 'undefined' || !Number.isInteger(record.version)) {
    throw new Error('startEdit(): the record needs an id and an integer version');
  }
  return { id: record.id, version: record.version, status: 'editing', message: '' };
}

/** The body for the update call: your changes plus the version you loaded. Never lets `changes` override it. */
export function buildUpdatePayload(edit, changes) {
  const payload = { ...(changes || {}) };
  payload.id = edit.id;
  payload.version = edit.version;
  return payload;
}

/** After a successful save: continue from the new version the server returned. */
export function afterSave(edit, saved) {
  const version = Number.isInteger(saved?.version) ? saved.version : edit.version + 1;
  return { ...edit, version, status: 'editing', message: '' };
}

/** After a failed save: a conflict becomes a prompt; any other error stays an error and keeps the version. */
export function afterError(edit, error) {
  if (isVersionConflict(error)) {
    return {
      ...edit,
      status: 'conflict',
      message: 'This was changed by someone else while you were editing. Reload to see their version, or review your changes and save again.',
    };
  }
  return { ...edit, status: 'error', message: error?.message || 'We could not save your changes. Please try again.' };
}

/** "Reload" adopts the latest row (losing the form edits); there is no silent overwrite option. */
export function reloadAfterConflict(latest) {
  return startEdit(latest);
}

// END OF FILE
