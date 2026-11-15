/**
 * cart-line.js (PLAN_P4 013): one cart row. It only DISPLAYS a quote line (CONTRACTS 6c): prices, discounts and
 * stock problems all come from quote_cart. `display` ({ image_url, slug }) is optional extra data for the picture and
 * the link (a quote line has neither). Blocking problems show inline and block checkout (cart-view-state.js).
 */
import { h } from '../core/dom.js';
import { buildPath } from '../core/router.js';
import { maxQuantityForLine, priceChangeMessage } from '../pages/lib/cart-view-state.js';
import { createQuantityStepper } from './quantity-stepper.js';
import { price } from './price.js';
import '../styles/components/basics.css';
import '../styles/components/cart-line.css';

const IMAGE_WIDTH = 160; // 4:5 box so the page does not jump while pictures load
const IMAGE_HEIGHT = 200;

/**
 * @param {{ line: object, display?: { image_url?: string|null, slug?: string|null }, notice?: object|null,
 *           priceChange?: { from_minor: number, to_minor: number }|null, formatMoney: (minor: number) => string,
 *           onQuantity: (variantId: string, quantity: number) => void, onRemove: (variantId: string) => void }} options
 * @returns {{ el: HTMLElement, setBusy: (busy: boolean) => void }}
 */
export function createCartLine({ line, display, notice, priceChange, formatMoney, onQuantity, onRemove }) {
  const unavailable = notice?.code === 'unavailable';
  const stopped = unavailable || notice?.code === 'out_of_stock';
  const name = line.product_name || 'Item no longer available';
  const href = display?.slug ? buildPath('product', { slug: display.slug }) : null;

  const picture = display?.image_url
    ? h('img', { class: 'c-cart-line__image', src: display.image_url, alt: '', width: IMAGE_WIDTH, height: IMAGE_HEIGHT, loading: 'lazy', decoding: 'async' })
    : h('span', { class: 'c-cart-line__image c-cart-line__image--empty', 'aria-hidden': 'true' });
  const media = href ? h('a', { class: 'c-cart-line__media', href, tabindex: '-1', 'aria-hidden': 'true' }, [picture]) : h('div', { class: 'c-cart-line__media' }, [picture]);

  const title = href ? h('a', { class: 'c-cart-line__name', href }, name) : h('span', { class: 'c-cart-line__name' }, name);
  const meta = [line.color && `Color: ${line.color}`, line.size && `Size: ${line.size}`].filter(Boolean).join(' \u00b7 ');

  const stepper = createQuantityStepper({
    value: line.quantity,
    min: 1,
    max: maxQuantityForLine(line),
    label: `Quantity for ${name}`,
    disabled: stopped,
    onChange: (value) => onQuantity(line.variant_id, value),
  });

  const removeButton = h('button', { class: 'c-cart-line__remove', type: 'button', 'aria-label': `Remove ${name} from cart` }, 'Remove');
  removeButton.addEventListener('click', () => onRemove(line.variant_id));

  const notices = [];
  if (notice) {
    const fixButton =
      notice.code === 'insufficient_stock' && notice.maxQuantity > 0
        ? h('button', { class: 'c-cart-line__fix', type: 'button' }, `Change to ${notice.maxQuantity}`)
        : null;
    fixButton?.addEventListener('click', () => onQuantity(line.variant_id, notice.maxQuantity));
    notices.push(h('p', { class: 'c-cart-line__notice', 'data-severity': 'error' }, [notice.message, fixButton ? ' ' : null, fixButton]));
  }
  if (priceChange) {
    notices.push(h('p', { class: 'c-cart-line__notice', 'data-severity': 'warning' }, priceChangeMessage(priceChange, formatMoney)));
  }

  const money = unavailable
    ? null
    : h('div', { class: 'c-cart-line__money' }, [
        price({ price_minor: line.unit_price_minor, compare_at_minor: line.compare_at_minor ?? null }),
        h('p', { class: 'c-cart-line__subtotal' }, [h('span', { class: 'c-sr-only' }, 'Line total: '), formatMoney(line.line_subtotal_minor)]),
        line.line_discount_minor > 0 ? h('p', { class: 'c-cart-line__discount' }, `Code discount: \u2212${formatMoney(line.line_discount_minor)}`) : null,
      ]);

  const el = h('li', { class: ['c-cart-line', notice && 'c-cart-line--problem'], dataset: { variantId: line.variant_id } }, [
    media,
    h('div', { class: 'c-cart-line__body' }, [
      title,
      meta ? h('p', { class: 'c-cart-line__meta' }, meta) : null,
      money,
      h('div', { class: 'c-cart-line__actions' }, [unavailable ? null : stepper.el, removeButton]),
      ...notices,
    ]),
  ]);

  return {
    el,
    setBusy(busy) {
      el.setAttribute('aria-busy', busy ? 'true' : 'false');
      stepper.setDisabled(busy || stopped);
      removeButton.disabled = busy;
    },
  };
}

// END OF FILE
