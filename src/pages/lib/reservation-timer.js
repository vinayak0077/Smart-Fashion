/**
 * reservation-timer.js (PLAN_P5 007): countdown to the end of a stock reservation (D10, PART 5.8 additions).
 * The end time comes from the SERVER (`expires_at` of the order). This file only counts down to it; it does not decide that
 * an order expired: the server releases the stock and refuses payment. The display clock can be wrong, so reaching 0 only
 * changes what the page shows ("start again"), and the server is asked again before anything is paid.
 *
 * Pure apart from the timer: `now` and the timer functions can be passed in for tests.
 */

/**
 * Whole seconds left until `endsAt`, never below 0.
 * @param {string|number|Date|null|undefined} endsAt
 * @param {number} [now] milliseconds
 * @returns {number|null} null when there is no valid end time
 */
export function secondsLeft(endsAt, now = Date.now()) {
  if (endsAt === null || endsAt === undefined || endsAt === '') return null;
  const end = endsAt instanceof Date ? endsAt.getTime() : typeof endsAt === 'number' ? endsAt : Date.parse(String(endsAt));
  if (!Number.isFinite(end)) return null;
  return Math.max(0, Math.ceil((end - now) / 1000));
}

/** "28:05" or "1:02:03". */
export function formatCountdown(totalSeconds) {
  const s = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const two = (n) => String(n).padStart(2, '0');
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

/**
 * Words for screen readers (read out only at a few points so the page is not noisy).
 * @returns {string}
 */
export function countdownLabel(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s === 0) return 'Your reserved time has run out.';
  const minutes = Math.ceil(s / 60);
  return s < 60 ? `Less than a minute left to complete your order.` : `About ${minutes} minute${minutes === 1 ? '' : 's'} left to complete your order.`;
}

/** Seconds at which the page should announce the time left (once each). */
export const ANNOUNCE_AT = Object.freeze([300, 60, 0]);

/**
 * Starts a countdown.
 * @param {{ endsAt: string|number|Date|null, onTick?: (secondsLeft: number) => void, onExpire?: () => void,
 *           onAnnounce?: (secondsLeft: number) => void, now?: () => number,
 *           setTimer?: typeof setInterval, clearTimer?: typeof clearInterval }} options
 * @returns {{ stop: () => void, secondsLeft: () => number|null }} stop() is safe to call twice
 */
export function startReservationTimer({ endsAt, onTick, onExpire, onAnnounce, now = Date.now, setTimer = setInterval, clearTimer = clearInterval } = {}) {
  const first = secondsLeft(endsAt, now());
  if (first === null) return { stop() {}, secondsLeft: () => null };

  let stopped = false;
  let expired = false;
  let timer = null;
  const announced = new Set();

  function step() {
    if (stopped) return;
    const left = secondsLeft(endsAt, now());
    onTick?.(left);
    // Announce once per step when a new mark (5 minutes, 1 minute, 0) has been reached; marks we start past are not repeated.
    const crossed = ANNOUNCE_AT.filter((mark) => left <= mark && !announced.has(mark));
    if (crossed.length > 0) {
      for (const mark of crossed) announced.add(mark);
      onAnnounce?.(left);
    }
    if (left === 0 && !expired) {
      expired = true;
      stop();
      onExpire?.();
    }
  }

  function stop() {
    stopped = true;
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  step();
  if (!stopped) timer = setTimer(step, 1000);
  return { stop, secondsLeft: () => secondsLeft(endsAt, now()) };
}

// END OF FILE
