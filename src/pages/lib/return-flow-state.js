/**
 * return-flow-state.js (PLAN_P6 005): the 4-step return request (PART 5.10.10) as plain functions. Every function returns a NEW state.
 * Steps: items -> reason -> photos -> review. The browser only displays eligibility; the server (submit-return) decides again.
 * Order lines are { id, product_name, quantity, returned_quantity?, eligible? }. Reasons come from settings: [{ key, label }].
 */

export const RETURN_STEPS = Object.freeze(['items', 'reason', 'photos', 'review']);
export const COMMENT_MAX = 1000;
export const PHOTO_RULES = Object.freeze({ maxCount: 3, maxBytes: 5 * 1024 * 1024, types: Object.freeze(['image/jpeg', 'image/png', 'image/webp']) });

function maxQty(line) {
  const left = Number(line.quantity) - Number(line.returned_quantity || 0);
  return Number.isInteger(left) && left > 0 ? left : 0;
}

export function createReturnFlow(orderLines, { reasons = [] } = {}) {
  const lines = Array.isArray(orderLines) ? orderLines : [];
  return {
    step: 'items',
    items: lines.filter((l) => l && l.eligible !== false && maxQty(l) > 0).map((l) => ({ id: l.id, name: l.product_name || 'Item', max: maxQty(l) })),
    reasons: Array.isArray(reasons) ? reasons : [],
    quantities: {},
    reason: '',
    comment: '',
    photos: [],
  };
}

export function setQuantity(state, id, qty) {
  const line = state.items.find((i) => i.id === id);
  if (!line) return state;
  const n = Math.min(Math.max(Math.trunc(Number(qty)) || 0, 0), line.max);
  const quantities = { ...state.quantities };
  if (n === 0) delete quantities[id];
  else quantities[id] = n;
  return { ...state, quantities };
}

export const setReason = (state, reason) => ({ ...state, reason: String(reason || '') });
export const setComment = (state, comment) => ({ ...state, comment: String(comment || '') });
/** @param {{ name?: string, size: number, type: string }[]} photos */
export const setPhotos = (state, photos) => ({ ...state, photos: Array.isArray(photos) ? photos : [] });

/** @returns {{ ok: boolean, errors: Record<string,string> }} */
export function validateStep(state, step) {
  const errors = {};
  if (step === 'items' || step === 'review') {
    if (Object.keys(state.quantities).length === 0) errors.items = 'Choose at least one item to return.';
  }
  if (step === 'reason' || step === 'review') {
    if (!state.reason) errors.reason = 'Choose a reason.';
    else if (state.reasons.length > 0 && !state.reasons.some((r) => r.key === state.reason)) errors.reason = 'Choose a reason from the list.';
    if (state.comment.length > COMMENT_MAX) errors.comment = `Comments can be at most ${COMMENT_MAX} characters.`;
  }
  if (step === 'photos' || step === 'review') {
    if (state.photos.length > PHOTO_RULES.maxCount) errors.photos = `Add at most ${PHOTO_RULES.maxCount} photos.`;
    else if (state.photos.some((p) => !PHOTO_RULES.types.includes(p.type))) errors.photos = 'Photos must be JPG, PNG or WebP.';
    else if (state.photos.some((p) => !(p.size > 0) || p.size > PHOTO_RULES.maxBytes)) errors.photos = 'Each photo must be 5 MB or smaller.';
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

/** Moves forward only when the current step is valid. */
export function goNext(state) {
  const check = validateStep(state, state.step);
  const index = RETURN_STEPS.indexOf(state.step);
  if (!check.ok || index === RETURN_STEPS.length - 1) return { state, errors: check.errors };
  return { state: { ...state, step: RETURN_STEPS[index + 1] }, errors: {} };
}

export function goBack(state) {
  const index = RETURN_STEPS.indexOf(state.step);
  return index <= 0 ? state : { ...state, step: RETURN_STEPS[index - 1] };
}

/** What is sent to submit-return, or null if anything is invalid. Photos are uploaded separately. */
export function buildSubmission(state) {
  if (!validateStep(state, 'review').ok) return null;
  return {
    items: Object.entries(state.quantities).map(([order_item_id, quantity]) => ({ order_item_id, quantity })),
    reason: state.reason,
    comment: state.comment.trim(),
    photo_count: state.photos.length,
  };
}

// END OF FILE
