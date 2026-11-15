/**
 * Markdown -> safe HTML for admin-written text (product descriptions, articles, policy pages).
 * Order matters: marked turns Markdown into HTML, THEN the sanitizer removes everything not on the allowlist
 * (CONTRACTS 3.2 SAFE_HTML_CONFIG). The result is safe to hand to setSafeHTML().
 */
import { marked } from 'marked';
import { escapeText, sanitizeToFragment } from '../core/dom.js';

marked.setOptions({ gfm: true, breaks: true });

/**
 * @param {unknown} markdown
 * @returns {string} sanitized HTML ('' for empty input)
 */
export function renderMarkdown(markdown) {
  if (typeof markdown !== 'string' || !markdown.trim()) return '';
  if (typeof document === 'undefined') return `<p>${escapeText(markdown)}</p>`; // no DOM (plain Node): plain text, never raw HTML
  const html = marked.parse(markdown, { async: false });
  const box = document.createElement('div');
  box.appendChild(sanitizeToFragment(String(html)));
  return box.innerHTML;
}

// END OF FILE
