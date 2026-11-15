/**
 * gallery.js (PLAN_P2 file 048): gallery base for the product page. Styles live in basics.css (.c-gallery).
 * One large stage, previous/next buttons, thumbnails. Keyboard: Left/Right arrows on the stage and thumbnails.
 * Swipe on touch screens. The lightbox with zoom is built on top in Phase 3 (use onOpen to hook it up).
 * Images come from the product (url + alt). With no images the stage shows a plain "No image" message.
 */
import { h } from '../core/dom.js';
import { announce } from '../core/a11y.js';
import { icon } from './icons.js';
import '../styles/components/basics.css';

const IMAGE_WIDTH = 800; // 4:5 box, width and height set so the page never jumps (PART 3.8)
const IMAGE_HEIGHT = 1000;
const SWIPE_MIN_PX = 40;

/**
 * @param {Array<{ url: string, alt?: string }>} images
 * @param {{ index?: number, onChange?: (index: number) => void, onOpen?: (index: number) => void }} [opts]
 * @returns {{ el: HTMLElement, show: (index: number) => void, setImages: (images: Array<{url: string, alt?: string}>, index?: number) => void, getIndex: () => number }}
 */
export function createGallery(images = [], { index = 0, onChange, onOpen } = {}) {
  let list = [];
  let current = 0;

  const stage = h('div', { class: 'c-gallery__stage', tabindex: '0', role: 'group', 'aria-roledescription': 'carousel', 'aria-label': 'Product images' });
  const thumbs = h('ul', { class: 'c-gallery__thumbs' });
  const el = h('div', { class: 'c-gallery' }, [stage, thumbs]);

  const prev = h('button', { class: 'c-gallery__nav c-gallery__nav--prev', type: 'button', 'aria-label': 'Previous image' }, [icon('chevronLeft')]);
  const next = h('button', { class: 'c-gallery__nav c-gallery__nav--next', type: 'button', 'aria-label': 'Next image' }, [icon('chevronRight')]);
  prev.addEventListener('click', () => show(current - 1));
  next.addEventListener('click', () => show(current + 1));

  function clean(items) {
    return (Array.isArray(items) ? items : []).filter((i) => typeof i?.url === 'string' && i.url);
  }

  function renderStage() {
    stage.replaceChildren();
    if (list.length === 0) {
      stage.append(h('div', { class: 'c-gallery__empty' }, 'No image available'));
      return;
    }
    const image = list[current];
    const img = h('img', {
      class: 'c-gallery__image',
      src: image.url,
      alt: image.alt || '',
      width: IMAGE_WIDTH,
      height: IMAGE_HEIGHT,
      fetchpriority: current === 0 ? 'high' : undefined,
    });
    if (typeof onOpen === 'function') {
      img.style.cursor = 'zoom-in';
      img.addEventListener('click', () => onOpen(current));
    }
    stage.append(img);
    if (list.length > 1) stage.append(prev, next);
  }

  function renderThumbs() {
    thumbs.replaceChildren();
    if (list.length < 2) return;
    list.forEach((image, i) => {
      const button = h(
        'button',
        { class: 'c-gallery__thumb', type: 'button', 'aria-label': `Show image ${i + 1} of ${list.length}`, 'aria-current': i === current ? 'true' : undefined },
        [h('img', { src: image.url, alt: '', width: IMAGE_WIDTH / 10, height: IMAGE_HEIGHT / 10, loading: 'lazy' })],
      );
      button.addEventListener('click', () => show(i));
      thumbs.append(h('li', {}, [button]));
    });
  }

  function show(i, { silent = false } = {}) {
    if (list.length === 0) return;
    const target = (i + list.length) % list.length;
    if (target === current && stage.firstChild) return;
    current = target;
    renderStage();
    renderThumbs();
    if (!silent) {
      announce(`Image ${current + 1} of ${list.length}`);
      onChange?.(current);
    }
  }

  stage.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      show(current - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      show(current + 1);
    }
  });

  let startX = null;
  stage.addEventListener('touchstart', (event) => {
    startX = event.touches[0]?.clientX ?? null;
  }, { passive: true });
  stage.addEventListener('touchend', (event) => {
    if (startX === null) return;
    const delta = (event.changedTouches[0]?.clientX ?? startX) - startX;
    startX = null;
    if (Math.abs(delta) >= SWIPE_MIN_PX) show(delta < 0 ? current + 1 : current - 1);
  }, { passive: true });

  function setImages(next_, startIndex = 0) {
    list = clean(next_);
    current = list.length ? Math.min(Math.max(0, startIndex), list.length - 1) : 0;
    renderStage();
    renderThumbs();
  }

  setImages(images, index);
  return { el, show, setImages, getIndex: () => current };
}

// END OF FILE
