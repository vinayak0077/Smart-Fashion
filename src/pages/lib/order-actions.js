/**
 * order-actions.js (PLAN_P6 003): which buttons an order shows. DISPLAY ONLY: the server (cancel-order, submit-return) decides again.
 * Rules (D17): cancel at once before the order is packed; "request cancellation" when packed and not shipped;
 * "request return" only after delivery and inside the return window (setting return_window_days, default 7).
 * If delivered_at is missing the return is NOT offered (safest option).
 */

const BEFORE_PACKED = new Set(['pending_payment', 'awaiting_confirmation', 'confirmed', 'processing']);
const DAY_MS = 86400000;

/** @returns {string|null} ISO time when the return window ends, or null if it cannot be worked out */
export function returnDeadline(deliveredAt, windowDays) {
  const start = Date.parse(deliveredAt);
  if (!Number.isFinite(start) || !Number.isInteger(windowDays) || windowDays < 0) return null;
  return new Date(start + windowDays * DAY_MS).toISOString();
}

/**
 * @param {{ status?: string, delivered_at?: string|null }|null} order
 * @param {{ returnWindowDays?: number, now?: Date|string|number }} [options]
 * @returns {{ cancel: boolean, requestCancellation: boolean, requestReturn: boolean, review: boolean, returnDeadline: string|null, returnWindowClosed: boolean }}
 */
export function getOrderActions(order, { returnWindowDays = 7, now = new Date() } = {}) {
  const none = { cancel: false, requestCancellation: false, requestReturn: false, review: false, returnDeadline: null, returnWindowClosed: false };
  if (!order || typeof order.status !== 'string') return none;
  if (BEFORE_PACKED.has(order.status)) return { ...none, cancel: true };
  if (order.status === 'packed') return { ...none, requestCancellation: true };
  if (order.status === 'delivered') {
    const deadline = returnDeadline(order.delivered_at, returnWindowDays);
    const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
    const open = deadline !== null && Number.isFinite(nowMs) && nowMs <= Date.parse(deadline);
    return { ...none, requestReturn: open, review: true, returnDeadline: deadline, returnWindowClosed: deadline !== null && !open };
  }
  return none;
}

// END OF FILE
