/**
 * a11y.js  -  accessibility helpers (PART 3.10, decision D30).
 * Focus trap for menus/modals, focus restore, screen-reader announcements.
 */
const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** All keyboard-focusable elements inside a container, in page order. */
export function getFocusable(container) {
  return Array.from(container.querySelectorAll(FOCUSABLE)).filter(
    (el) => !el.hidden && el.getAttribute('aria-hidden') !== 'true' && !el.closest('[hidden]')
  );
}

/**
 * Keep Tab / Shift+Tab inside a container (open menu, modal). Moves focus into it.
 * @returns {() => void} call to release the trap
 */
export function trapFocus(container) {
  const onKeydown = (event) => {
    if (event.key !== 'Tab') return;
    const items = getFocusable(container);
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !container.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !container.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };
  container.addEventListener('keydown', onKeydown);
  const items = getFocusable(container);
  if (items.length > 0) items[0].focus();
  else {
    if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1');
    container.focus();
  }
  return () => container.removeEventListener('keydown', onKeydown);
}

/**
 * Remember the currently focused element. Call the returned function to put focus back
 * (for example, after closing a menu focus returns to the button that opened it).
 */
export function rememberFocus() {
  const previous = document.activeElement;
  return () => {
    if (previous && typeof previous.focus === 'function' && document.contains(previous))
      previous.focus();
  };
}

const LIVE_REGION_IDS = { polite: 'sf-live-polite', assertive: 'sf-live-assertive' };

function getLiveRegion(politeness) {
  const id = LIVE_REGION_IDS[politeness];
  let region = document.getElementById(id);
  if (!region) {
    region = document.createElement('div');
    region.id = id;
    region.className = 'u-visually-hidden';
    region.setAttribute('aria-live', politeness);
    region.setAttribute('aria-atomic', 'true');
    document.body.appendChild(region);
  }
  return region;
}

/**
 * Say something to screen-reader users without moving focus ("Added to cart").
 * @param {string} message
 * @param {{ politeness?: 'polite'|'assertive' }} [options]
 */
export function announce(message, { politeness = 'polite' } = {}) {
  const region = getLiveRegion(politeness);
  region.textContent = ''; // clearing first makes repeated identical messages announce again
  setTimeout(() => {
    region.textContent = String(message);
  }, 50);
}

/** True when the visitor asked their device for less motion. */
export function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Move keyboard/screen-reader focus to <main id="main"> (use after in-page navigation). */
export function focusMain() {
  const main = document.getElementById('main');
  if (main) main.focus({ preventScroll: true });
}
