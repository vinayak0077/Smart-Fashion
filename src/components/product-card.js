/**
 * product-card.js (PLAN_P2 file 047): baseline product card (final design is discussed later, PART 4 Phase 2).
 * Input is a ProductSummary (CONTRACTS section 2). The card only shows data it is given: no invented prices or badges.
 * The wishlist heart is a separate button (never inside the link). Pass onWishlistToggle to show it.
 * Styles: product-card.css (layout) and basics.css (price).
 */
import { h } from '../core/dom.js';
import { buildPath } from '../core/router.js';
import { icon } from './icons.js';
import { price } from './price.js';
import '../styles/components/basics.css';
import '../styles/components/product-card.css';

const IMAGE_WIDTH = 800; // 4:5 box (PART 3.8): width and height set so the page never jumps while images load
const IMAGE_HEIGHT = 1000;

function rating(product) {
  const count = Number.isInteger(product.rating_count) ? product.rating_count : 0;
  if (!(count > 0) || typeof product.rating_avg !== 'number') return null;
  const average = Math.round(product.rating_avg * 10) / 10;
  return h('p', { class: 'c-product-card__rating' }, [
    h('span', { class: 'c-sr-only' }, `Rated ${average} out of 5 from ${count} ${count === 1 ? 'review' : 'reviews'}`),
    h('span', { 'aria-hidden': 'true' }, [icon('star', { filled: true }), ` ${average} (${count})`]),
  ]);
}

/**
 * @param {import('../repositories/types.js').ProductSummary} product
 * @param {{ wished?: boolean, onWishlistToggle?: (product: object, button: HTMLButtonElement) => void, loading?: 'lazy'|'eager' }} [opts]
 * @returns {HTMLElement}
 */
export function productCard(product, { wished = false, onWishlistToggle, loading = 'lazy' } = {}) {
  if (!product?.slug || !product?.name) throw new Error('productCard(): a product with a slug and a name is required');
  const outOfStock = product.in_stock === false;
  const badges = (Array.isArray(product.badges) ? product.badges : []).filter((b) => typeof b === 'string' && b.trim());

  const media = h('div', { class: 'c-product-card__media' }, [
    product.image_url
      ? h('img', {
          class: 'c-product-card__image',
          src: product.image_url,
          alt: '', // the product name right below is the link text; an alt here would be read twice
          width: IMAGE_WIDTH,
          height: IMAGE_HEIGHT,
          loading,
          decoding: 'async',
        })
      : null,
    badges.length || outOfStock
      ? h('ul', { class: 'c-product-card__badges' }, [
          ...badges.map((b) => h('li', { class: 'c-product-card__badge' }, b)),
          outOfStock ? h('li', { class: 'c-product-card__badge c-product-card__badge--muted' }, 'Sold out') : null,
        ])
      : null,
  ]);

  const link = h('a', { class: 'c-product-card__link', href: buildPath('product', { slug: product.slug }) }, [
    media,
    h('h3', { class: 'c-product-card__title' }, product.name),
  ]);

  const children = [link, price(product), rating(product)];

  if (typeof onWishlistToggle === 'function') {
    const button = h(
      'button',
      {
        class: 'c-product-card__wish',
        type: 'button',
        'aria-pressed': wished ? 'true' : 'false',
        'aria-label': wished ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`,
      },
      [icon('heart', { filled: wished })],
    );
    button.addEventListener('click', () => onWishlistToggle(product, button));
    children.push(button);
  }

  return h('article', { class: ['c-product-card', outOfStock && 'c-product-card--sold-out'], dataset: product.id ? { productId: product.id } : undefined }, children);
}

/**
 * Updates a card's heart after the wishlist changed (keeps label and pressed state in step).
 * @param {HTMLButtonElement} button
 * @param {{ name: string }} product
 * @param {boolean} wished
 */
export function setWished(button, product, wished) {
  button.setAttribute('aria-pressed', wished ? 'true' : 'false');
  button.setAttribute('aria-label', wished ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`);
  button.replaceChildren(icon('heart', { filled: wished }));
}

// END OF FILE
