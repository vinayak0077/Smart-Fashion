/**
 * price.js (PLAN_P2 file 046): price display. Styles live in basics.css (.c-price).
 * Money is always integer paise. The saving percentage is a display label only (money.js discountPercent, rounded down).
 * A compare-at price that is not higher than the price is ignored (no fake "sale").
 */
import { h } from '../core/dom.js';
import { discountPercent, formatMoney, isMinor } from '../core/money.js';
import '../styles/components/basics.css';

/**
 * @param {{ price_minor: number, compare_at_minor?: number|null }} amounts
 * @param {{ size?: 'md'|'lg', showPercent?: boolean }} [opts]
 * @returns {HTMLElement}
 */
export function price({ price_minor, compare_at_minor = null } = {}, { size = 'md', showPercent = true } = {}) {
  if (!isMinor(price_minor)) {
    // never show a made-up number: say the price is missing
    return h('p', { class: 'c-price' }, [h('span', { class: 'c-price__current' }, 'Price unavailable')]);
  }
  const onSale = isMinor(compare_at_minor) && compare_at_minor > price_minor;
  const classes = ['c-price'];
  if (onSale) classes.push('c-price--sale');
  if (size === 'lg') classes.push('c-price--lg');

  const children = [];
  if (onSale) {
    children.push(h('span', { class: 'c-sr-only' }, 'Sale price '));
  }
  children.push(h('span', { class: 'c-price__current' }, formatMoney(price_minor)));
  if (onSale) {
    children.push(
      h('span', { class: 'c-sr-only' }, ' Original price '),
      h('s', { class: 'c-price__compare' }, formatMoney(compare_at_minor)),
    );
    const percent = discountPercent(compare_at_minor, price_minor);
    if (showPercent && percent > 0) children.push(h('span', { class: 'c-price__off' }, `${percent}% off`));
  }
  return h('p', { class: classes.join(' ') }, children);
}

// END OF FILE
