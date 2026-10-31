/**
 * dom.js  -  safe ways to build page content (PART 3.7 and 3.10).
 * RULE: never assign a raw string to innerHTML. Use h() for your own markup (text is always
 * escaped) and setSafeHTML() for admin-written content such as Markdown output.
 */
import DOMPurify from 'dompurify';

const FORBIDDEN_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed']);
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'poster', 'xlink:href']);
const PROPERTY_ATTRIBUTES = new Set(['value', 'checked', 'selected', 'disabled', 'indeterminate']);
const BLOCKED_PROPS = new Set(['innerHTML', 'outerHTML', 'srcdoc', 'insertAdjacentHTML']);
const SAFE_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

/** Escape text for the rare case where a string must be placed inside markup. */
export function escapeText(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** True for http(s)/mailto/tel links and for relative links. False for javascript:, data:, etc. */
export function isSafeUrl(value) {
  // Browsers ignore tabs/newlines/spaces inside a URL scheme ("java\nscript:"), so remove them.
  // eslint-disable-next-line no-control-regex -- control characters are exactly what we must strip
  const compact = String(value ?? '').replace(/[\u0000-\u0020\u007F]/g, '');
  if (compact.startsWith('//')) return false; // protocol-relative: could point anywhere
  const scheme = compact.match(/^([a-z][a-z0-9+.-]*):/i);
  return scheme ? SAFE_SCHEMES.has(scheme[1].toLowerCase()) : true;
}

function appendChildren(parent, children) {
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined || child === false || child === true) continue;
    if (Array.isArray(child)) appendChildren(parent, child);
    else if (typeof Node !== 'undefined' && child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child))); // text is NEVER parsed as HTML
  }
}

/**
 * Element builder.
 *   h('button', { class: 'c-button', type: 'button', onClick: handler }, ['Add to cart'])
 * Props: class | className (string or array), dataset (object), style (object only),
 * on<Event> (function), true/false for boolean attributes, anything else becomes an attribute.
 * @param {string} tag
 * @param {Record<string, unknown>} [props]
 * @param {unknown} [children] string | Node | array of those
 * @returns {HTMLElement}
 */
export function h(tag, props = {}, children = []) {
  if (!/^[a-z][a-z0-9-]*$/i.test(tag) || FORBIDDEN_TAGS.has(tag.toLowerCase())) {
    throw new TypeError(`h(): the tag "${tag}" is not allowed`);
  }
  const element = document.createElement(tag);

  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (BLOCKED_PROPS.has(key))
      throw new TypeError(`h(): "${key}" is not allowed. Use setSafeHTML().`);

    if (key === 'class' || key === 'className') {
      const names = Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value);
      if (names) element.setAttribute('class', names);
    } else if (key === 'dataset' && typeof value === 'object') {
      Object.assign(element.dataset, value);
    } else if (key === 'style') {
      // A style="..." attribute is blocked by our Content-Security-Policy; set properties instead.
      if (typeof value !== 'object') throw new TypeError('h(): style must be an object');
      for (const [name, v] of Object.entries(value)) {
        if (name.startsWith('--')) element.style.setProperty(name, String(v));
        else element.style[name] = v;
      }
    } else if (/^on[A-Z]/.test(key)) {
      if (typeof value !== 'function') throw new TypeError(`h(): ${key} must be a function`);
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (PROPERTY_ATTRIBUTES.has(key)) {
      element[key] = value;
    } else if (URL_ATTRIBUTES.has(key) && !isSafeUrl(value)) {
      console.warn(`h(): dropped an unsafe ${key} value`);
    } else {
      element.setAttribute(key, value === true ? '' : String(value));
    }
  }

  appendChildren(element, children);
  return element;
}

/** Remove everything inside an element. */
export function clear(element) {
  element.replaceChildren();
  return element;
}

/** Replace the contents of an element with the given nodes/text. */
export function replaceContent(element, ...nodes) {
  element.replaceChildren();
  appendChildren(element, nodes);
  return element;
}

/** Strict allowlist for admin-authored Markdown output (decision D14). Nothing else survives. */
export const SAFE_HTML_CONFIG = Object.freeze({
  ALLOWED_TAGS: [
    'p',
    'br',
    'hr',
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'span',
    'blockquote',
    'code',
    'pre',
    'h2',
    'h3',
    'h4',
    'ul',
    'ol',
    'li',
    'a',
    'img',
    'figure',
    'figcaption',
    'table',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
  ],
  ALLOWED_ATTR: [
    'href',
    'title',
    'alt',
    'src',
    'width',
    'height',
    'loading',
    'colspan',
    'rowspan',
    'target',
    'rel',
  ],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  // Only web links, email, phone, in-page anchors and site-relative paths.
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|\/(?!\/)|#|\?)/i,
  // DOMPurify checks EVERY attribute value against the pattern above unless it is listed here.
  // These hold plain words/numbers (not links), so they must be exempt or they get stripped.
  ADD_URI_SAFE_ATTR: ['target', 'rel', 'width', 'height', 'loading', 'colspan', 'rowspan'],
});

let hookInstalled = false;
function installLinkHook() {
  if (hookInstalled) return;
  hookInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    // DOMPurify lets <img src="data:..."> through by default. We do not want that: only web
    // links and site-relative paths are allowed for any src/href.
    for (const name of ['src', 'href']) {
      if (node.hasAttribute(name) && !isSafeUrl(node.getAttribute(name)))
        node.removeAttribute(name);
    }
    if (node.tagName !== 'A') return;
    if (node.getAttribute('target') === '_blank') node.setAttribute('rel', 'noopener noreferrer');
    else node.removeAttribute('target');
  });
}

/** Return sanitized HTML as a DocumentFragment (never parsed from an unchecked string). */
export function sanitizeToFragment(html, config = SAFE_HTML_CONFIG) {
  installLinkHook();
  return DOMPurify.sanitize(String(html ?? ''), { ...config, RETURN_DOM_FRAGMENT: true });
}

/** Put admin-authored HTML into an element, after DOMPurify has cleaned it. */
export function setSafeHTML(element, html, config = SAFE_HTML_CONFIG) {
  element.replaceChildren(sanitizeToFragment(html, config));
  return element;
}

/** querySelector shortcuts. */
export function qs(selector, root = document) {
  return root.querySelector(selector);
}
export function qsa(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}
