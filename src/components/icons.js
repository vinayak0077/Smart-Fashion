/**
 * icons.js (PLAN_P2 file 058, added): small inline SVG icons for the shared components.
 * Icons inherit the text colour (stroke="currentColor"). Decorative by default; pass `label` for a meaningful icon.
 */
const NS = 'http://www.w3.org/2000/svg';

const PATHS = Object.freeze({
  menu: 'M4 7h16M4 12h16M4 17h16',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4.2-4.2',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  bag: 'M6 8h12l1 12H5L6 8zm3 0V7a3 3 0 0 1 6 0v1',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 8a7 7 0 0 1 14 0',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12l5 5L20 7',
  chevronLeft: 'M15 5l-7 7 7 7',
  chevronRight: 'M9 5l7 7-7 7',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 8v5m0-8.5v.01',
  alert: 'M12 4 3 20h18L12 4zm0 6v5m0 2.5v.01',
  star: 'M12 4l2.5 5.2 5.6.8-4 4 1 5.6L12 17l-5.1 2.6 1-5.6-4-4 5.6-.8L12 4z',
});

/** @returns {string[]} names of every icon */
export const ICON_NAMES = Object.freeze(Object.keys(PATHS));

/**
 * @param {keyof typeof PATHS} name
 * @param {{ label?: string, filled?: boolean }} [opts]
 * @returns {SVGElement}
 */
export function icon(name, { label, filled = false } = {}) {
  const d = PATHS[name];
  if (!d) throw new Error(`icon(): unknown icon "${name}"`);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '1.5em');
  svg.setAttribute('height', '1.5em');
  svg.setAttribute('fill', filled ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', `c-icon c-icon--${name}`);
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
  }
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

// END OF FILE
