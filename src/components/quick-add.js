/**
 * quick-add.js (PLAN_P3 file 013): a small dialog for choosing color and size from a product card.
 * It NEVER adds an unspecified variant: color (when there is more than one) and size must both be chosen,
 * and the chosen pair must match a real variant. Services are passed in, so this file has no data code.
 *
 *   openQuickAdd({ product, loadProduct, loadAvailability, addToCart, onAdded })
 *     product          ProductSummary from the card (name, slug, price)
 *     loadProduct()    -> Promise<Product>   (variants[], colors[])
 *     loadAvailability(variantIds) -> Promise<Record<id, { available }>>  (optional; unknown stock counts as available)
 *     addToCart(variantId, qty) -> Promise<void>
 */
import { h } from '../core/dom.js';
import { userMessage } from '../core/errors.js';
import { buildPath } from '../core/router.js';
import { openModal } from './modal.js';
import { price } from './price.js';
import '../styles/components/basics.css';
import '../styles/components/quick-add.css';

const HEX_RE = /^#[0-9a-f]{3,8}$/i;
let groupCounter = 0;

/**
 * A group of radio buttons. Options: { value, label, available?, swatch? }.
 * Unavailable options are disabled (and say so to screen readers) but stay visible.
 */
function choiceGroup({ legend, kind, onChange }) {
  groupCounter += 1;
  const name = `sf-quick-add-${kind}-${groupCounter}`;
  const list = h('div', { class: ['c-quick-add__choices', `c-quick-add__choices--${kind}`] });
  const el = h('fieldset', { class: 'c-quick-add__group' }, [h('legend', { class: 'c-quick-add__legend' }, legend), list]);
  let value = '';

  function render(options) {
    const hadFocus = list.contains(document.activeElement);
    list.replaceChildren(
      ...options.map((o) => {
        const input = h('input', { class: 'c-quick-add__input', type: 'radio', name, value: o.value, checked: o.value === value, disabled: o.available === false });
        input.addEventListener('change', () => {
          value = o.value;
          onChange?.(value);
        });
        const swatch = h('span', { class: 'c-quick-add__swatch', 'aria-hidden': 'true' });
        if (kind === 'color' && typeof o.swatch === 'string' && HEX_RE.test(o.swatch)) swatch.style.setProperty('--swatch', o.swatch);
        return h('label', { class: ['c-quick-add__choice', o.available === false && 'is-unavailable'] }, [
          input,
          kind === 'color' ? swatch : null,
          h('span', { class: 'c-quick-add__choice-text' }, o.available === false ? `${o.label} (sold out)` : o.label),
        ]);
      }),
    );
    if (hadFocus) (list.querySelector('input:checked') ?? list.querySelector('input:not(:disabled)'))?.focus();
  }

  return {
    el,
    setOptions(options, nextValue = value) {
      value = nextValue;
      render(options);
    },
  };
}

/** The variant for a chosen color and size, or null. Color is ignored when the product has only one. */
export function findVariant(variants, { colorSlug = '', size = '', needsColor = false } = {}) {
  if (!size) return null;
  return (variants ?? []).find((v) => v.size === size && (!needsColor || v.color_slug === colorSlug)) ?? null;
}

/** The "Quick add" button shown under a card. */
export function quickAddButton(product, onClick) {
  const soldOut = product?.in_stock === false;
  const button = h(
    'button',
    {
      class: 'c-button c-button--secondary c-quick-add__trigger',
      type: 'button',
      disabled: soldOut,
      'aria-label': soldOut ? `${product.name} is sold out` : `Quick add ${product.name}`,
    },
    soldOut ? 'Sold out' : 'Quick add',
  );
  button.addEventListener('click', () => onClick?.(product, button));
  return button;
}

/** @returns {{ el: HTMLElement, close: (result?: unknown) => void, closed: Promise<unknown> }} */
export function openQuickAdd({ product, loadProduct, loadAvailability, addToCart, onAdded }) {
  let full = null;
  let availability = {};
  let colorValue = '';
  let sizeValue = '';
  let busy = false;
  let colorSel = null;
  let sizeSel = null;
  let needsColor = false;

  const body = h('div', { class: 'c-quick-add' });
  const message = h('p', { class: 'c-quick-add__message', role: 'alert', hidden: true }, '');
  const priceBox = h('div', { class: 'c-quick-add__price' }, [price(product)]);
  const addButton = h('button', { class: 'c-button c-button--primary', type: 'button', disabled: true }, 'Add to cart');
  const modal = openModal({ title: product?.name ?? 'Quick add', content: body, actions: [addButton], size: 'sm' });

  const isAvailable = (v) => {
    const a = availability[v.id];
    return a === undefined ? true : a.available > 0;
  };

  function say(text) {
    message.textContent = text;
    message.hidden = !text;
  }

  function sizeOptions() {
    const sizes = [...new Set(full.variants.map((v) => v.size))];
    return sizes.map((size) => ({
      value: size,
      label: size,
      available: full.variants.some((v) => v.size === size && (!needsColor || !colorValue || v.color_slug === colorValue) && isAvailable(v)),
    }));
  }

  function colorOptions() {
    return full.colors.map((c) => ({
      value: c.slug,
      label: c.name,
      swatch: c.swatch_hex ?? undefined,
      available: full.variants.some((v) => v.color_slug === c.slug && (!sizeValue || v.size === sizeValue) && isAvailable(v)),
    }));
  }

  function refresh() {
    sizeSel.setOptions(sizeOptions(), sizeValue);
    colorSel?.setOptions(colorOptions(), colorValue);
    const chosen = findVariant(full.variants, { colorSlug: colorValue, size: sizeValue, needsColor });
    const shown = chosen ?? null;
    priceBox.replaceChildren(price(shown ? { price_minor: shown.price_minor, compare_at_minor: shown.compare_at_minor } : product));
  }

  function showForm() {
    needsColor = full.colors.length > 1;
    colorValue = full.colors.length === 1 ? full.colors[0].slug : '';
    const parts = [priceBox];

    if (needsColor) {
      colorSel = choiceGroup({
        legend: 'Color',
        kind: 'color',
        onChange: (value) => {
          colorValue = value;
          say('');
          refresh();
        },
      });
      colorSel.setOptions(colorOptions(), colorValue);
      parts.push(colorSel.el);
    }
    sizeSel = choiceGroup({
      legend: 'Size',
      kind: 'size',
      onChange: (value) => {
        sizeValue = value;
        say('');
        refresh();
      },
    });
    sizeSel.setOptions(sizeOptions(), sizeValue);
    parts.push(sizeSel.el, message, h('a', { class: 'c-quick-add__details', href: buildPath('product', { slug: product.slug }) }, 'View full details'));
    body.replaceChildren(...parts);
    addButton.disabled = false;
  }

  async function load() {
    body.replaceChildren(h('p', { class: 'c-quick-add__status', role: 'status' }, 'Loading options\u2026'));
    addButton.disabled = true;
    try {
      full = await loadProduct();
      if (!full?.variants?.length) throw new Error('This product has no options to choose from.');
      if (typeof loadAvailability === 'function') {
        try {
          availability = (await loadAvailability(full.variants.map((v) => v.id))) ?? {};
        } catch {
          availability = {}; // stock is checked again by the cart, so a failed look-up must not block choosing
        }
      }
      showForm();
    } catch (error) {
      const retry = h('button', { class: 'c-button c-button--secondary', type: 'button' }, 'Try again');
      retry.addEventListener('click', load);
      body.replaceChildren(h('p', { class: 'c-quick-add__message', role: 'alert' }, userMessage(error)), retry);
    }
  }

  addButton.addEventListener('click', async () => {
    if (busy || !full) return;
    if (needsColor && !colorValue) return say('Please choose a color.');
    if (!sizeValue) return say('Please choose a size.');
    const variant = findVariant(full.variants, { colorSlug: colorValue, size: sizeValue, needsColor });
    if (!variant) return say('That combination is not available. Please choose another.');
    if (!isAvailable(variant)) return say('Sorry, that option is sold out.');

    busy = true;
    addButton.disabled = true;
    addButton.textContent = 'Adding\u2026';
    say('');
    try {
      await addToCart(variant.id, 1);
      modal.close(true);
      onAdded?.(variant, full);
    } catch (error) {
      say(userMessage(error));
      busy = false;
      addButton.disabled = false;
      addButton.textContent = 'Add to cart';
    }
  });

  load();
  return modal;
}

// END OF FILE
