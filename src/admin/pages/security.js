// @path: src/admin/pages/security.js
/**
 * admin/security (PLAN_P7 017): MFA (authenticator app) enrolment and removal (D12).
 * Open to any signed-in person (the guard level is 'session'), because a new staff member must enrol BEFORE they can
 * be recognised as staff. Customers who open it can enrol too; that grants nothing (staff rights come only from a
 * staff_members row, which the page cannot create).
 * Removal: the last verified authenticator cannot be removed (adminAccessService.removeFactor refuses).
 * P7-25: the QR is now shown as a picture (<img> with the svg as a data address), which is how Supabase intends it to be used.
 * A picture cannot run scripts, and it keeps its own colours, so page CSS cannot turn it black or blank. A white
 * frame is drawn behind it so a transparent QR is still readable. If the picture fails to load, the old
 * element-by-element copy (safeQr) is tried, and then the typed key is the fallback.
 */
import { h } from '../../core/dom.js';
import { safeNextPath } from '../../core/router.js';
import { adminAccessService } from '../../services/admin-access-service.js';
import { authService } from '../../services/auth-service.js';
import { initAdminPage } from '../guard.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TAGS = new Set(['svg', 'g', 'path', 'rect', 'polygon', 'circle', 'title']);
const SHAPES = new Set(['path', 'rect', 'polygon', 'circle']);
const ATTRS = new Set(['viewBox', 'width', 'height', 'x', 'y', 'd', 'fill', 'stroke', 'transform', 'fill-rule', 'shape-rendering', 'points', 'cx', 'cy', 'r', 'rx', 'ry', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']);
const PAINT = /^(#[0-9a-fA-F]{3,8}|none|currentColor)$/;

/** Pulls the plain svg text out of whatever Supabase sent (a data address, encoded or not). '' when there is none. */
function svgText(value) {
  const raw = String(value ?? '');
  let text = raw;
  if (!text.includes('<svg')) {
    try {
      text = decodeURIComponent(raw.split(',').slice(1).join(','));
    } catch {
      return '';
    }
  }
  const start = text.indexOf('<svg');
  if (start < 0) return '';
  text = text.slice(start);
  if (/<script|<foreignObject|\son[a-z]+\s*=/i.test(text)) return '';
  return text;
}

function copySafe(node) {
  if (node.nodeType !== 1 || !TAGS.has(node.localName)) return null;
  const clone = document.createElementNS(SVG_NS, node.localName);
  for (const attr of Array.from(node.attributes)) {
    if (ATTRS.has(attr.name)) clone.setAttribute(attr.name, attr.value);
  }
  if (SHAPES.has(node.localName)) {
    const fromStyle = {};
    for (const part of String(node.getAttribute('style') ?? '').split(';')) {
      const [name, ...rest] = part.split(':');
      const key = String(name).trim();
      if (key === 'fill' || key === 'stroke') fromStyle[key] = rest.join(':').trim();
    }
    const fill = fromStyle.fill ?? node.getAttribute('fill');
    const stroke = fromStyle.stroke ?? node.getAttribute('stroke');
    if (fill && PAINT.test(fill)) clone.style.fill = fill;
    else if (stroke) clone.style.fill = 'none';
    if (stroke && PAINT.test(stroke)) clone.style.stroke = stroke;
  }
  if (node.localName === 'title') clone.textContent = node.textContent;
  for (const child of Array.from(node.childNodes)) {
    const copy = copySafe(child);
    if (copy) clone.append(copy);
  }
  return clone;
}

/** Fallback only. @returns {SVGElement|null} null when the text is not a plain QR svg */
export function safeQr(svgDataUrl) {
  try {
    const text = svgText(svgDataUrl);
    if (!text) return null;
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'svg') return null;
    const svg = copySafe(doc.documentElement);
    if (!svg) return null;
    svg.style.display = 'block';
    svg.style.shapeRendering = 'crispEdges';
    svg.style.width = 'min(100%, 12rem)';
    svg.style.height = 'auto';
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'QR code for your authenticator app');
    return svg;
  } catch {
    return null;
  }
}

/** The QR as a picture inside a white frame. @returns {HTMLElement|null} */
export function qrPicture(svgDataUrl) {
  const text = svgText(svgDataUrl);
  if (!text) return null;
  const img = document.createElement('img');
  img.alt = 'QR code for your authenticator app';
  img.width = 192;
  img.height = 192;
  img.style.display = 'block';
  img.style.width = 'min(100%, 12rem)';
  img.style.height = 'auto';
  img.style.imageRendering = 'pixelated';
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  const frame = h('div', {});
  frame.style.display = 'inline-block';
  frame.style.padding = '0.75rem';
  frame.style.background = 'var(--color-surface)';
  frame.append(img);
  img.addEventListener('error', () => {
    const fallback = safeQr(svgDataUrl);
    frame.replaceChildren(fallback || h('span', {}, 'The picture could not be shown. Use the key below.'));
  });
  return frame;
}

function nextPath() {
  return safeNextPath(new URLSearchParams(location.search).get('next'), '/admin/index.html');
}

const main = () => document.getElementById('main');

async function draw(session) {
  let factors;
  try {
    factors = await adminAccessService.listFactors();
  } catch {
    main().replaceChildren(h('p', { role: 'alert' }, 'We could not load your security settings. Reload the page.'));
    return;
  }
  const verified = factors.filter((f) => f.status === 'verified');
  if (session.aal !== 'aal2' && verified.length > 0) {
    location.replace(`/admin/login.html?step=mfa&next=${encodeURIComponent(nextPath())}`);
    return;
  }
  const status = h('p', { role: 'status' });
  const parts = [h('h1', {}, 'Security'), h('p', {}, 'Staff accounts must use an authenticator app (such as Google Authenticator or Authy).')];

  if (verified.length > 0) {
    parts.push(
      h('h2', {}, 'Your authenticators'),
      h(
        'ul',
        {},
        verified.map((factor) => {
          const remove = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Remove');
          remove.addEventListener('click', async () => {
            if (!window.confirm('Remove this authenticator? You will not be able to use it to sign in.')) return;
            remove.disabled = true;
            status.textContent = '';
            try {
              await adminAccessService.removeFactor(factor.id);
              await draw(authService.getSession());
            } catch (error) {
              status.textContent = error?.message || 'We could not remove it. Please try again.';
              remove.disabled = false;
            }
          });
          return h('li', {}, [factor.name || 'Authenticator', ' ', remove]);
        }),
      ),
    );
  }

  const enrolBox = h('div', {});
  const addButton = h('button', { type: 'button', class: 'c-button c-button--primary' }, verified.length ? 'Add another authenticator' : 'Set up authenticator');
  addButton.addEventListener('click', () => startEnrol(enrolBox, addButton, status));
  parts.push(h('h2', {}, verified.length ? 'Add another' : 'Set up'), addButton, enrolBox, status);

  parts.push(h('p', {}, [h('a', { href: '/admin/index.html' }, 'Go to the dashboard')]));
  main().replaceChildren(...parts);
}

async function startEnrol(box, button, status) {
  button.disabled = true;
  status.textContent = '';
  let started;
  try {
    started = await adminAccessService.startEnrol();
  } catch (error) {
    status.textContent = error?.message || 'We could not start the setup. Please try again.';
    button.disabled = false;
    return;
  }
  const qr = qrPicture(started.qrSvg) || safeQr(started.qrSvg);
  const code = h('input', { id: 'enrol-code', name: 'code', class: 'c-input', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '7', required: true });
  const verify = h('button', { type: 'submit', class: 'c-button c-button--primary' }, 'Verify and finish');
  const form = h('form', { novalidate: true }, [h('label', { for: 'enrol-code' }, 'Code from the app'), code, h('div', {}, [verify])]);
  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    verify.disabled = true;
    status.textContent = '';
    try {
      await adminAccessService.verify(started.factorId, code.value);
      location.replace(nextPath());
    } catch (error) {
      status.textContent = error?.message || 'That code did not work. Wait for a new code and try again.';
      busy = false;
      verify.disabled = false;
    }
  });
  box.replaceChildren(
    h('p', {}, 'Scan this picture with your authenticator app, or type the key by hand.'),
    qr || h('p', {}, 'The picture could not be shown. Use the key below.'),
    h('p', {}, ['Key: ', h('code', {}, started.secret)]),
    form,
  );
  code.focus();
}

async function start() {
  const ctx = await initAdminPage({ access: 'session' });
  if (!ctx) return;
  document.title = 'Security - Smart Fashion admin';
  await draw(ctx.session);
}

start();

// END OF FILE
