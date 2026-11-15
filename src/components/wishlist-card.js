/**
 * wishlist-card.js (PLAN_P4 file 020): one saved product on the wishlist page.
 * Reuses productCard for the picture, name and price. Adds "Move to cart" (opens the shared quick-add chooser,
 * so a size/colour is always chosen) and "Remove". This file holds no data code: the page passes the actions in.
 * Also builds the "no longer available" card for a saved product that was removed or hidden.
 */
import { h } from '../core/dom.js';
import { productCard } from './product-card.js';
import { quickAddButton } from './quick-add.js';
import '../styles/components/basics.css';
import '../styles/components/wishlist-card.css';

/**
 * @param {import('../repositories/types.js').ProductSummary} product
 * @param {{ onMoveToCart?: (product: object, button: HTMLButtonElement) => void, onRemove?: (product: object) => void }} [opts]
 * @returns {HTMLElement}
 */
export function createWishlistCard(product, { onMoveToCart, onRemove } = {}) {
  const card = productCard(product);
  const actions = h('div', { class: 'c-wishlist-card__actions' }, [
    quickAddButton(product, (p, button) => onMoveToCart?.(p, button)),
    h(
      'button',
      {
        class: 'c-button c-button--secondary c-wishlist-card__remove',
        type: 'button',
        'aria-label': `Remove ${product.name} from wishlist`,
        onClick: () => onRemove?.(product),
      },
      'Remove',
    ),
  ]);
  const wrap = h('li', { class: 'c-wishlist-card', dataset: { productId: product.id ?? '' } }, [card, actions]);
  return wrap;
}

/**
 * A saved product we can no longer show. Only the remove action is offered.
 * @param {string} productId
 * @param {{ onRemove?: (productId: string) => void }} [opts]
 * @returns {HTMLElement}
 */
export function createUnavailableCard(productId, { onRemove } = {}) {
  return h('li', { class: 'c-wishlist-card c-wishlist-card--gone', dataset: { productId } }, [
    h('div', { class: 'c-wishlist-card__gone' }, [
      h('p', { class: 'c-wishlist-card__gone-title' }, 'No longer available'),
      h('p', { class: 'c-wishlist-card__gone-text' }, 'This product has been removed from the store.'),
    ]),
    h('div', { class: 'c-wishlist-card__actions' }, [
      h(
        'button',
        {
          class: 'c-button c-button--secondary c-wishlist-card__remove',
          type: 'button',
          'aria-label': 'Remove unavailable product from wishlist',
          onClick: () => onRemove?.(productId),
        },
        'Remove',
      ),
    ]),
  ]);
}

// END OF FILE
