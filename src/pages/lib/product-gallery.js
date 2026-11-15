/**
 * product-gallery.js (PLAN_P3 037, added): the picture column of the product page (brief 5.2).
 * Big picture, clickable thumbnails, arrows, swipe on touch screens, and a click on the picture opens the ONE lightbox.
 * No data code: product.js passes the pictures in and calls setImages() when the colour changes.
 * Styles (.c-gallery*) are added in product.css (plan item 028). Needed there: `.c-gallery__open { touch-action: pan-y; }`.
 * Images: [{ url, url_480?, url_1600?, alt?, width?, height? }]
 */
import { icon } from '../../components/icons.js';
import { openLightbox } from '../../components/lightbox.js';
import { announce } from '../../core/a11y.js';
import { h } from '../../core/dom.js';

const IMAGE_WIDTH = 800; // 4:5 box (PART 3.8), used when a picture has no size of its own
const IMAGE_HEIGHT = 1000;
const SWIPE_MIN_PX = 50;

function cleanImages(images) {
  return (Array.isArray(images) ? images : []).filter((image) => image && typeof image.url === 'string' && image.url);
}

/**
 * @param {{ images: object[], name?: string }} options
 * @returns {{ el: HTMLElement, setImages: (images: object[]) => void, getIndex: () => number, destroy: () => void }}
 */
export function createGallery({ images, name = '' } = {}) {
  let list = cleanImages(images);
  let index = 0;
  let swiped = false;
  let swipeStart = null;

  const img = h('img', { class: 'c-gallery__image', decoding: 'async', loading: 'eager', fetchpriority: 'high', draggable: 'false' });
  const openButton = h('button', { type: 'button', class: 'c-gallery__open', 'aria-label': 'Open image viewer' }, [img]);
  const prevButton = h('button', { type: 'button', class: 'c-gallery__nav c-gallery__nav--prev', 'aria-label': 'Previous image' }, [icon('chevronLeft')]);
  const nextButton = h('button', { type: 'button', class: 'c-gallery__nav c-gallery__nav--next', 'aria-label': 'Next image' }, [icon('chevronRight')]);
  const counter = h('p', { class: 'c-gallery__counter', 'aria-hidden': 'true' });
  const empty = h('p', { class: 'c-gallery__empty' }, 'No picture available yet.');
  const stage = h('div', { class: 'c-gallery__stage' }, [openButton, prevButton, nextButton, counter, empty]);
  const thumbs = h('ul', { class: 'c-gallery__thumbs', 'aria-label': 'Product pictures' });
  const el = h('div', { class: 'c-gallery' }, [stage, thumbs]);

  function renderThumbs() {
    thumbs.replaceChildren();
    thumbs.hidden = list.length < 2;
    list.forEach((image, n) => {
      const button = h(
        'button',
        { type: 'button', class: 'c-gallery__thumb', 'aria-label': `Show image ${n + 1} of ${list.length}`, 'aria-current': n === index ? 'true' : 'false' },
        [h('img', { class: 'c-gallery__thumb-image', src: image.url_480 || image.url, alt: '', width: 96, height: 120, loading: 'lazy', decoding: 'async' })],
      );
      button.addEventListener('click', () => show(n));
      thumbs.append(h('li', { class: 'c-gallery__thumb-item' }, [button]));
    });
  }

  function markThumbs() {
    [...thumbs.children].forEach((item, n) => {
      item.firstElementChild?.setAttribute('aria-current', n === index ? 'true' : 'false');
    });
  }

  function draw() {
    const has = list.length > 0;
    openButton.hidden = !has;
    empty.hidden = has;
    const many = list.length > 1;
    prevButton.hidden = !many;
    nextButton.hidden = !many;
    counter.hidden = !many;
    if (!has) return;
    const image = list[index];
    img.src = image.url;
    img.alt = image.alt || name;
    img.width = image.width || IMAGE_WIDTH;
    img.height = image.height || IMAGE_HEIGHT;
    counter.textContent = `${index + 1} / ${list.length}`;
    img.classList.remove('is-fresh');
    void img.offsetWidth; // restart the fade (it is switched off for reduced motion in CSS)
    img.classList.add('is-fresh');
    markThumbs();
  }

  function show(n, { say = true } = {}) {
    if (list.length === 0) return;
    index = ((n % list.length) + list.length) % list.length;
    draw();
    if (say && list.length > 1) announce(`Image ${index + 1} of ${list.length}`);
  }

  function openViewer() {
    if (list.length === 0) return;
    openLightbox({
      images: list,
      index,
      onClose: (last) => show(last, { say: false }),
    });
  }

  openButton.addEventListener('click', () => {
    if (swiped) {
      swiped = false; // this click came from a swipe, not a tap
      return;
    }
    openViewer();
  });
  openButton.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      show(index + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      show(index - 1);
    }
  });
  openButton.addEventListener('pointerdown', (event) => {
    swiped = false; // a swipe that produced no click must not swallow the next tap
    swipeStart = event.pointerType === 'mouse' ? null : { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  openButton.addEventListener('pointerup', (event) => {
    if (!swipeStart || swipeStart.id !== event.pointerId) return;
    const dx = event.clientX - swipeStart.x;
    const dy = event.clientY - swipeStart.y;
    swipeStart = null;
    if (list.length > 1 && Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > Math.abs(dy)) {
      swiped = true;
      show(dx < 0 ? index + 1 : index - 1);
    }
  });
  openButton.addEventListener('pointercancel', () => {
    swipeStart = null;
  });
  prevButton.addEventListener('click', () => show(index - 1));
  nextButton.addEventListener('click', () => show(index + 1));

  renderThumbs();
  draw();

  return {
    el,
    /** New set of pictures (after a colour change). Goes back to the first picture. */
    setImages(next) {
      list = cleanImages(next);
      index = 0;
      renderThumbs();
      draw();
    },
    getIndex: () => index,
    destroy() {
      el.remove();
    },
  };
}

// END OF FILE
