/**
 * lightbox.js (PLAN_P3 file 022): ONE full-screen image viewer with zoom (brief 5.2).
 * Arrows, swipe, keyboard (arrows / Escape / + / -), focus trap, focus returned to the opener,
 * the next image is preloaded. Only one lightbox is open at a time.
 * Images: [{ url, url_1600?, alt?, width?, height? }]  (the large size is used when present).
 */
import { announce, prefersReducedMotion, rememberFocus, trapFocus } from '../core/a11y.js';
import { lockScroll, unlockScroll } from './drawer.js';
import { icon } from './icons.js';
import '../styles/components/basics.css';
import '../styles/components/lightbox.css';

const ZOOM_SCALE = 2.5;
const SWIPE_MIN_PX = 50;
const TAP_MAX_PX = 6;
const KEY_PAN_PX = 80;

let current = null;
let counter = 0;

function bigUrl(image) {
  return image.url_1600 || image.url || '';
}

/**
 * @param {{ images: Array<{ url: string, url_1600?: string, alt?: string, width?: number, height?: number }>,
 *           index?: number, onClose?: (lastIndex: number) => void }} options
 * @returns {{ el: HTMLElement, close: () => void, show: (index: number) => void, getIndex: () => number }}
 */
export function openLightbox({ images, index = 0, onClose } = {}) {
  if (!Array.isArray(images) || images.length === 0) throw new Error('openLightbox(): images are required');
  current?.close();

  counter += 1;
  const labelId = `sf-lightbox-label-${counter}`;
  const restoreFocus = rememberFocus();
  const total = images.length;
  let i = Math.min(Math.max(Number.isInteger(index) ? index : 0, 0), total - 1);
  let scale = 1;
  let tx = 0;
  let ty = 0;
  let done = false;
  let release = null;

  const root = document.createElement('div');
  root.className = 'c-lightbox';

  const backdrop = document.createElement('div');
  backdrop.className = 'c-lightbox__backdrop';

  const dialog = document.createElement('div');
  dialog.className = 'c-lightbox__dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', labelId);

  const label = document.createElement('h2');
  label.className = 'c-sr-only';
  label.id = labelId;
  label.textContent = 'Product images';

  const stage = document.createElement('div');
  stage.className = 'c-lightbox__stage';

  const img = document.createElement('img');
  img.className = 'c-lightbox__image';
  img.draggable = false;
  stage.append(img);

  const counterEl = document.createElement('p');
  counterEl.className = 'c-lightbox__counter';
  counterEl.setAttribute('aria-hidden', 'true');

  function makeButton(className, name, text, extra = {}) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `c-lightbox__button ${className}`;
    b.setAttribute('aria-label', text);
    b.append(icon(name));
    for (const [k, v] of Object.entries(extra)) b.setAttribute(k, v);
    return b;
  }

  const closeButton = makeButton('c-lightbox__close', 'close', 'Close image viewer');
  const zoomButton = makeButton('c-lightbox__zoom', 'plus', 'Zoom in', { 'aria-pressed': 'false' });
  const prevButton = makeButton('c-lightbox__nav c-lightbox__nav--prev', 'chevronLeft', 'Previous image');
  const nextButton = makeButton('c-lightbox__nav c-lightbox__nav--next', 'chevronRight', 'Next image');
  if (total < 2) {
    prevButton.hidden = true;
    nextButton.hidden = true;
  }

  dialog.append(label, stage, counterEl, closeButton, zoomButton, prevButton, nextButton);
  root.append(backdrop, dialog);

  function clampPan() {
    const rect = stage.getBoundingClientRect();
    const maxX = ((scale - 1) * rect.width) / 2;
    const maxY = ((scale - 1) * rect.height) / 2;
    tx = Math.min(Math.max(tx, -maxX), maxX);
    ty = Math.min(Math.max(ty, -maxY), maxY);
  }

  function applyTransform() {
    img.style.setProperty('--lb-x', `${tx}px`);
    img.style.setProperty('--lb-y', `${ty}px`);
    img.style.setProperty('--lb-scale', String(scale));
    root.classList.toggle('is-zoomed', scale > 1);
    zoomButton.setAttribute('aria-pressed', scale > 1 ? 'true' : 'false');
    zoomButton.setAttribute('aria-label', scale > 1 ? 'Zoom out' : 'Zoom in');
    zoomButton.replaceChildren(icon(scale > 1 ? 'minus' : 'plus'));
  }

  function setZoom(on) {
    scale = on ? ZOOM_SCALE : 1;
    tx = 0;
    ty = 0;
    applyTransform();
  }

  function preload(n) {
    if (total < 2) return;
    const next = images[(n + 1) % total];
    if (next) new Image().src = bigUrl(next);
  }

  function show(n) {
    const target = ((n % total) + total) % total;
    i = target;
    const image = images[i];
    img.src = bigUrl(image);
    img.alt = image.alt || '';
    if (image.width && image.height) {
      img.width = image.width;
      img.height = image.height;
    }
    counterEl.textContent = `${i + 1} / ${total}`;
    setZoom(false);
    announce(`Image ${i + 1} of ${total}`);
    preload(i);
  }

  // ---- pointer: tap toggles zoom, drag pans when zoomed, horizontal swipe changes image ----
  let pointer = null;
  stage.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, startTx: tx, startTy: ty };
    stage.setPointerCapture?.(event.pointerId);
  });
  stage.addEventListener('pointermove', (event) => {
    if (!pointer || event.pointerId !== pointer.id || scale === 1) return;
    tx = pointer.startTx + (event.clientX - pointer.x);
    ty = pointer.startTy + (event.clientY - pointer.y);
    clampPan();
    applyTransform();
  });
  function endPointer(event) {
    if (!pointer || event.pointerId !== pointer.id) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer = null;
    if (event.type === 'pointercancel') return;
    const moved = Math.hypot(dx, dy);
    if (moved <= TAP_MAX_PX) {
      setZoom(scale === 1);
    } else if (scale === 1 && Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy)) {
      show(dx < 0 ? i + 1 : i - 1);
    }
  }
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);

  function onKeydown(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      if (scale > 1) {
        event.preventDefault();
        if (event.key === 'ArrowRight') tx -= KEY_PAN_PX;
        if (event.key === 'ArrowLeft') tx += KEY_PAN_PX;
        if (event.key === 'ArrowDown') ty -= KEY_PAN_PX;
        if (event.key === 'ArrowUp') ty += KEY_PAN_PX;
        clampPan();
        applyTransform();
      } else if (event.key === 'ArrowRight') {
        show(i + 1);
      } else if (event.key === 'ArrowLeft') {
        show(i - 1);
      }
    } else if (event.key === '+' || event.key === '=') {
      setZoom(true);
    } else if (event.key === '-') {
      setZoom(false);
    }
  }

  function close() {
    if (done) return;
    done = true;
    document.removeEventListener('keydown', onKeydown);
    release?.();
    root.classList.remove('is-open');
    root.remove();
    unlockScroll();
    restoreFocus();
    if (current === controller) current = null;
    onClose?.(i);
  }

  closeButton.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  zoomButton.addEventListener('click', () => setZoom(scale === 1));
  prevButton.addEventListener('click', () => show(i - 1));
  nextButton.addEventListener('click', () => show(i + 1));

  document.body.append(root);
  lockScroll();
  show(i);
  if (!prefersReducedMotion()) {
    void root.offsetWidth; // let the browser see the closed state so the fade animates
  }
  root.classList.add('is-open');
  release = trapFocus(dialog);
  document.addEventListener('keydown', onKeydown);

  const controller = { el: root, close, show, getIndex: () => i };
  current = controller;
  return controller;
}

/** Closes the open lightbox, if any (page changes, tests). */
export function closeLightbox() {
  current?.close();
}

// END OF FILE
