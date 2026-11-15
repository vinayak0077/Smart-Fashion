/**
 * content-toc.js (PLAN_P6 011): table of contents and "last updated" text for content pages (PART 5.10.5).
 * Works on the markdown SOURCE text; the page still renders the markdown through the sanitizer (D14). Headings inside code fences are ignored.
 */

export const TOC_MIN_HEADINGS = 3;

export function slugifyHeading(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-') || 'section';
}

/** @returns {{ level: 2|3, text: string, id: string }[]} (## and ### headings; repeated names get -2, -3 ...) */
export function extractHeadings(markdown) {
  const out = [];
  const used = new Map();
  let inFence = false;
  for (const line of String(markdown || '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const text = m[2].replace(/[`*_~]/g, '').trim();
    const base = slugifyHeading(text);
    const count = (used.get(base) || 0) + 1;
    used.set(base, count);
    out.push({ level: m[1].length, text, id: count === 1 ? base : `${base}-${count}` });
  }
  return out;
}

/** Long pages only: fewer than TOC_MIN_HEADINGS headings means no table of contents. */
export function tableOfContents(markdown) {
  const headings = extractHeadings(markdown);
  return headings.length >= TOC_MIN_HEADINGS ? headings : [];
}

/** @returns {string} "Last updated 6 November 2026", or "" when the date is missing or wrong */
export function lastUpdatedText(value) {
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return '';
  return `Last updated ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(t))}`;
}

// END OF FILE
