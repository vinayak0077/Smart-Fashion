/**
 * buy-box.js (PLAN_P3 file 023): the right-hand column of the product page (brief 5.2, D04).
 * Name, price, colour, size, stock text, quantity, Add to Cart, Buy Now, wishlist heart, size-guide link.
 * No data code: services and actions are passed in (P3-17).
 *  - Add to Cart / Buy Now stay disabled (aria-disabled, so a click can explain why) until a size and colour are chosen.
 *  - Stock must be loaded first; it is checked again just before adding. The quantity can never pass the stock.
 *  - The colour is kept in the URL by the PAGE through onColorChange (this component never touches the address bar).
 */
import { announce } from '../core/a11y.js';
import { h } from '../core/dom.js';
import {
  DEFAULT_MAX_QUANTITY,
  availableFor,
  clampQuantity,
  colorOptions,
  colorSlug,
  findVariant,
  getColors,
  initialSelection,
  maxQuantity,
  missingChoices,
  missingMessage,
  priceFor,
  selectColor,
  selectSize,
  sizeOptions,
  stockStatus,
} from '../pages/lib/variant-select.js';
import { createColorSelector } from './color-selector.js';
import { icon } from './icons.js';
import { price } from './price.js';
import { createQuantityStepper } from './quantity-stepper.js';
import { createSizeSelector } from './size-selector.js';
import { toast } from './toast.js';
import '../styles/components/basics.css';
import '../styles/components/buy-box.css';

/**
 * @param {{
 *   product: { id: string, name: string, variants: object[], price_minor?: number, compare_at_minor?: number|null },
 *   availability?: Record<string, { available: number }>|null,   // null = stock not loaded yet
 *   search?: string,                                               // location.search, for ?color=
 *   cart: { add: (variantId: string, qty: number) => Promise<void> },
 *   wishlist: { toggle: Function, has: (productId: string) => boolean, subscribe?: Function },
 *   getAvailability?: (variantIds: string[]) => Promise<Record<string, { available: number }>>,
 *   onColorChange?: (slug: string) => void,
 *   onSelectionChange?: (selection: { color: string|null, size: string|null }) => void,
 *   onBuyNow?: (variantId: string, quantity: number) => void,      // Buy Now is not drawn without it
 *   onSizeGuide?: () => void,                                      // size-guide link is not drawn without it
 * }} options
 * @returns {{ el: HTMLElement, getSelection: () => object, getVariant: () => object|null, setColor: (slug: string) => void,
 *             setAvailability: (a: object|null) => void, destroy: () => void }}
 */
export function createBuyBox({
  product,
  availability = null,
  search = '',
  cart,
  wishlist,
  getAvailability,
  onColorChange,
  onSelectionChange,
  onBuyNow,
  onSizeGuide,
} = {}) {
  if (!product || !Array.isArray(product.variants)) throw new Error('createBuyBox(): a product with variants is required');
  if (!cart || !wishlist) throw new Error('createBuyBox(): cart and wishlist services are required');

  const variants = product.variants;
  const hasColors = getColors(variants).length > 0;
  const hasSizes = variants.some((v) => v.size);
  let avail = availability;
  let selection = initialSelection(variants, search);
  let busy = false;
  let syncing = false;
  let showMissing = false;

  const currentVariant = () => {
    if (hasColors || hasSizes) {
      if (hasColors && hasSizes) return findVariant(variants, selection.color, selection.size);
      if (hasSizes) return variants.find((v) => v.size === selection.size) ?? null;
      return variants.find((v) => colorSlug(v) === selection.color) ?? null;
    }
    return variants.length === 1 ? variants[0] : null;
  };

  // ---- parts ----
  const priceSlot = h('div', { class: 'c-buybox__price' });
  const stockEl = h('p', { class: 'c-buybox__stock', 'aria-live': 'polite' });
  const messageEl = h('p', { class: 'c-buybox__message', role: 'status' });

  const colorSel = hasColors
    ? createColorSelector(mapColors(), {
        name: 'color',
        legend: 'Colour',
        value: selection.color ?? undefined,
        required: true,
        onChange: (arg) => {
          if (!syncing) chooseColor(typeof arg === 'string' ? arg : colorSel.getValue());
        },
      })
    : null;

  const sizeSel = hasSizes
    ? createSizeSelector(mapSizes(), {
        name: 'size',
        legend: 'Size',
        value: selection.size ?? undefined,
        required: true,
        onChange: (arg) => {
          if (!syncing) chooseSize(typeof arg === 'string' ? arg : sizeSel.getValue());
        },
      })
    : null;

  const guideButton = onSizeGuide
    ? h('button', { type: 'button', class: 'c-buybox__guide', onClick: () => onSizeGuide() }, 'Size guide')
    : null;

  const stepper = createQuantityStepper({
    value: 1,
    min: 1,
    max: DEFAULT_MAX_QUANTITY,
    label: 'Quantity',
    disabled: true,
  });

  const addButton = h('button', { type: 'button', class: 'c-button c-button--primary c-buybox__add', onClick: () => attempt(addToCart) }, 'Add to cart');
  const buyButton = onBuyNow
    ? h('button', { type: 'button', class: 'c-button c-button--secondary c-buybox__buy', onClick: () => attempt(buyNow) }, 'Buy now')
    : null;
  const heartButton = h('button', { type: 'button', class: 'c-buybox__wish', onClick: onWishClick });

  const el = h('section', { class: 'c-buybox', 'aria-label': 'Buy this product' }, [
    h('h1', { class: 'c-buybox__title' }, product.name),
    priceSlot,
    colorSel?.el,
    sizeSel ? h('div', { class: 'c-buybox__size' }, [sizeSel.el, guideButton]) : null,
    stockEl,
    h('div', { class: 'c-buybox__qty' }, [h('span', { class: 'c-buybox__qty-label' }, 'Quantity'), stepper.el]),
    messageEl,
    h('div', { class: 'c-buybox__actions' }, [addButton, heartButton, buyButton]),
  ]);

  const unsubscribeWish = typeof wishlist.subscribe === 'function' ? wishlist.subscribe(() => renderHeart()) : null;

  // ---- option lists ----
  function mapColors() {
    return colorOptions(variants, selection.size, avail).map((c) => ({
      value: c.slug,
      label: c.name,
      swatch: c.swatch_hex ?? undefined,
      available: c.available === null ? true : c.inStock,
    }));
  }
  function mapSizes() {
    return sizeOptions(variants, selection.color, avail).map((o) => ({
      value: o.size,
      label: o.size,
      available: o.available === null ? true : o.inStock,
    }));
  }

  // ---- choices ----
  function chooseColor(slug) {
    if (!slug) return;
    selection = selectColor(variants, selection, slug);
    showMissing = false;
    render();
    onColorChange?.(slug);
    onSelectionChange?.(selection);
  }
  function chooseSize(size) {
    if (!size) return;
    selection = selectSize(selection, size);
    showMissing = false;
    render();
    onSelectionChange?.(selection);
  }

  // ---- drawing ----
  function renderHeart() {
    const on = wishlist.has(product.id) === true;
    heartButton.setAttribute('aria-pressed', on ? 'true' : 'false');
    heartButton.setAttribute('aria-label', on ? 'Remove from wishlist' : 'Add to wishlist');
    heartButton.replaceChildren(icon('heart', { filled: on }));
  }

  function setReady(button, ready) {
    button.setAttribute('aria-disabled', ready ? 'false' : 'true');
  }

  function render() {
    syncing = true;
    const variant = currentVariant();
    const count = availableFor(variant, avail);
    const max = maxQuantity(count);

    const shown = priceFor(product, variant);
    priceSlot.replaceChildren(
      ...(shown
        ? [
            shown.from ? h('span', { class: 'c-buybox__from' }, 'From ') : null,
            price({ price_minor: shown.price_minor, compare_at_minor: shown.compare_at_minor }, { size: 'lg' }),
          ].filter(Boolean)
        : [price({ price_minor: null })]),
    );

    const status = variant ? stockStatus(count) : { state: 'unknown', text: '' };
    stockEl.textContent = status.text;
    stockEl.dataset.state = status.state;

    if (colorSel) {
      colorSel.setOptions(mapColors());
      colorSel.setValue(selection.color ?? '');
    }
    if (sizeSel) {
      sizeSel.setOptions(mapSizes());
      sizeSel.setValue(selection.size ?? '');
    }

    stepper.setMax(max > 0 ? max : DEFAULT_MAX_QUANTITY);
    stepper.setValue(clampQuantity(stepper.getValue(), max));
    stepper.setDisabled(!variant || max === 0);

    const ready = Boolean(variant) && count !== null && count > 0;
    setReady(addButton, ready);
    if (buyButton) setReady(buyButton, ready);

    const missing = missingChoices(variants, selection);
    if (showMissing && missing.length) {
      messageEl.textContent = missingMessage(missing);
      messageEl.classList.add('is-error');
      colorSel?.setError(missing.includes('color') ? 'Choose a colour' : '');
      sizeSel?.setError(missing.includes('size') ? 'Choose a size' : '');
    } else {
      messageEl.textContent = '';
      messageEl.classList.remove('is-error');
      colorSel?.setError('');
      sizeSel?.setError('');
    }
    renderHeart();
    syncing = false;
  }

  function say(text, isError = true) {
    messageEl.textContent = text;
    messageEl.classList.toggle('is-error', isError);
    if (text) announce(text);
  }

  function setBusy(on) {
    busy = on;
    for (const b of [addButton, buyButton]) {
      if (!b) continue;
      b.classList.toggle('is-loading', on);
      b.setAttribute('aria-busy', on ? 'true' : 'false');
    }
  }

  // ---- actions ----
  async function attempt(action) {
    if (busy) return;
    const missing = missingChoices(variants, selection);
    const variant = currentVariant();
    if (missing.length || !variant) {
      showMissing = true;
      render();
      announce(missingMessage(missing) || 'Please choose your options.');
      return;
    }
    if (avail === null) {
      say('Checking stock, one moment.', false);
      return;
    }
    setBusy(true);
    try {
      if (typeof getAvailability === 'function') {
        const fresh = await getAvailability([variant.id]);
        avail = { ...avail, ...fresh };
      }
      const max = maxQuantity(availableFor(variant, avail));
      const quantity = stepper.getValue();
      if (max === 0) {
        render();
        say('Sorry, this item has just gone out of stock.');
        return;
      }
      if (quantity > max) {
        render();
        say(`Only ${max} available, so the quantity was changed.`);
        return;
      }
      await action(variant, quantity);
    } catch (error) {
      toast.fromError(error);
    } finally {
      setBusy(false);
    }
  }

  async function addToCart(variant, quantity) {
    await cart.add(variant.id, quantity);
    say('', false);
    toast.success('Added to cart');
  }

  async function buyNow(variant, quantity) {
    onBuyNow(variant.id, quantity);
  }

  async function onWishClick() {
    try {
      const was = wishlist.has(product.id) === true;
      await wishlist.toggle(product.id, currentVariant()?.id);
      renderHeart();
      toast.info(was ? 'Removed from wishlist' : 'Saved to wishlist');
    } catch (error) {
      toast.fromError(error);
    }
  }

  render();

  return {
    el,
    getSelection: () => ({ ...selection }),
    getVariant: currentVariant,
    /** Apply a colour from outside (the "other colours" swatches, the Back button). Does not call onColorChange. */
    setColor(slug) {
      if (!getColors(variants).some((c) => c.slug === slug)) return;
      selection = selectColor(variants, selection, slug);
      showMissing = false;
      render();
      onSelectionChange?.(selection);
    },
    setAvailability(next) {
      avail = next;
      render();
    },
    destroy() {
      unsubscribeWish?.();
      el.remove();
    },
  };
}

// END OF FILE
