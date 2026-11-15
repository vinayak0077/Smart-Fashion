// @path: src/admin/components/product-form-variants.js
/**
 * product-form-variants.js (PLAN_P8-B 026): colours, sizes and the size table (SKU, own price, weight, opening stock).
 * Stock of saved sizes is shown but cannot be changed here (that is the Inventory module); "opening stock" is only the
 * starting quantity of a NEW size. Rows belong to a colour by its slug, which is fixed once the colour has sizes.
 * createVariantsSection({ colors, variants, onColorsChange }) -> { el, getValue() -> { colors, variants }, setErrors(colorErrors, variantErrors) }
 */
import { h } from '../../core/dom.js';
import { COMMON_SIZES, buildVariantMatrix } from '../lib/variant-model.js';
import { slugify } from '../lib/slug.js';
import '../../styles/components/basics.css';
import '../../styles/admin/product-form.css';

function input(label, value, onInput, { type = 'text', inputmode, maxlength, disabled = false, error = '' } = {}) {
  const control = h('input', { type, class: 'c-field__control', 'aria-label': label, inputmode, maxlength, disabled: disabled || undefined });
  control.value = value ?? '';
  if (error) control.setAttribute('aria-invalid', 'true');
  control.addEventListener('input', () => onInput(control.value));
  return h('div', { class: 'a-pform__cell' }, [control, error ? h('p', { class: 'c-field__error', role: 'alert' }, error) : null]);
}

/** @param {{ colors?: object[], variants?: object[], onColorsChange?: (colors: Array<{ slug: string, name: string }>) => void }} options */
export function createVariantsSection({ colors = [], variants = [], onColorsChange } = {}) {
  const colorList = colors.map((c) => ({ id: c.id, name: c.name, slug: c.slug, swatch_hex: c.swatch_hex || '' }));
  let rows = variants.map((v) => ({ ...v }));
  let colorErrors = [];
  let rowErrors = [];
  let sizesText = rows.length ? '' : 'S, M, L, XL';
  let skuPrefix = '';
  let note = '';
  const el = h('div', { class: 'a-pform__variants' });

  const nameOf = (slug) => colorList.find((c) => c.slug === slug)?.name || slug;
  const changed = () => onColorsChange?.(colorList.filter((c) => c.slug).map((c) => ({ slug: c.slug, name: c.name })));

  function addColor() {
    colorList.push({ id: undefined, name: '', slug: '', swatch_hex: '' });
    render();
    el.querySelector('[data-color-name]:last-of-type')?.focus();
    changed();
  }

  function removeColor(index) {
    const [gone] = colorList.splice(index, 1);
    rows = rows.filter((r) => r.color !== gone.slug);
    colorErrors = [];
    rowErrors = [];
    note = gone.slug ? `The colour "${gone.name}" and its sizes will be removed when you save.` : '';
    render();
    changed();
  }

  function addRows() {
    const sizes = sizesText.split(',').map((s) => s.trim()).filter(Boolean);
    const usable = colorList.filter((c) => c.name.trim());
    usable.forEach((c) => {
      if (!c.slug) c.slug = slugify(c.name);
    });
    if (usable.length === 0) {
      note = 'Add at least one colour first.';
    } else if (sizes.length === 0) {
      note = 'Type the sizes, for example S, M, L, XL.';
    } else {
      const before = rows.length;
      rows = buildVariantMatrix(usable, sizes, rows, { skuPrefix });
      note = rows.length === before ? 'Every colour and size already has a row.' : `${rows.length - before} new row(s) added. Check the SKUs, then save.`;
    }
    rowErrors = [];
    render();
    changed();
  }

  function colorBlock() {
    const list = colorList.map((c, i) => {
      const err = colorErrors[i] || {};
      const name = input('Colour name', c.name, (value) => {
        c.name = value;
        if (!c.id && !rows.some((r) => r.color === c.slug && c.slug)) c.slug = slugify(value);
        changed();
      }, { maxlength: 80, error: err.name });
      name.firstChild.setAttribute('data-color-name', '');
      const hex = input('Colour sample, like #1a2b3c (optional)', c.swatch_hex, (value) => { c.swatch_hex = value; }, { maxlength: 7, error: err.swatch_hex });
      const remove = h('button', { type: 'button', class: 'c-button c-button--secondary', 'aria-label': `Remove colour ${c.name || i + 1}`, onClick: () => removeColor(i) }, 'Remove');
      return h('div', { class: 'a-pform__colour' }, [name, hex, remove]);
    });
    const add = h('button', { type: 'button', class: 'c-button c-button--secondary', onClick: addColor }, 'Add a colour');
    return h('div', { class: 'a-pform__block' }, [h('h3', { class: 'a-pform__subhead' }, 'Colours'), ...list, add]);
  }

  function sizeBlock() {
    const sizesBox = input('Sizes, separated by commas', sizesText, (value) => { sizesText = value; }, { maxlength: 200 });
    const prefixBox = input('SKU start (optional), for example SF-SHIRT', skuPrefix, (value) => { skuPrefix = value; }, { maxlength: 30 });
    const common = h('p', { class: 'c-field__hint' }, `Common sizes: ${COMMON_SIZES.join(', ')}.`);
    const build = h('button', { type: 'button', class: 'c-button c-button--primary', onClick: addRows }, 'Add rows for every colour and size');
    return h('div', { class: 'a-pform__block' }, [
      h('h3', { class: 'a-pform__subhead' }, 'Sizes'),
      h('label', { class: 'c-field__label' }, ['Sizes', sizesBox]),
      common,
      h('label', { class: 'c-field__label' }, ['SKU start', prefixBox]),
      build,
      note ? h('p', { class: 'c-field__hint', role: 'status' }, note) : null,
    ]);
  }

  function table() {
    if (rows.length === 0) return h('p', { class: 'c-field__hint' }, 'No sizes yet. Add colours and sizes above, then press "Add rows".');
    const head = h('tr', {}, ['Colour', 'Size', 'SKU', 'Own price (\u20B9)', 'Weight (g)', 'Stock', 'Active', ''].map((t) => h('th', { scope: 'col' }, t)));
    const body = rows.map((row, i) => {
      const err = rowErrors[i] || {};
      const isNew = !row.id;
      const stock = isNew
        ? input('Opening stock', row.opening_stock, (v) => { row.opening_stock = v; }, { inputmode: 'numeric', maxlength: 7, error: err.opening_stock })
        : h('td', {}, row.stock ? String(row.stock.on_hand) : '\u2014');
      const active = h('input', { type: 'checkbox', 'aria-label': `Active: ${nameOf(row.color)} ${row.size}` });
      active.checked = row.is_active !== false;
      active.addEventListener('change', () => { row.is_active = active.checked; });
      const remove = h('button', { type: 'button', class: 'c-button c-button--secondary', 'aria-label': `Remove ${nameOf(row.color)} ${row.size}`, onClick: () => { rows.splice(i, 1); rowErrors = []; render(); } }, 'Remove');
      const cell = (node) => (node.tagName === 'TD' ? node : h('td', {}, [node]));
      return h('tr', {}, [
        h('td', {}, nameOf(row.color) + (err.color ? ` (${err.color})` : '')),
        cell(input('Size', row.size, (v) => { row.size = v; }, { maxlength: 20, error: err.size })),
        cell(input('SKU', row.sku, (v) => { row.sku = v; }, { maxlength: 64, error: err.sku })),
        cell(input('Own price in rupees (optional)', row.price, (v) => { row.price = v; }, { inputmode: 'decimal', error: err.price })),
        cell(input('Weight in grams (optional)', row.weight_grams, (v) => { row.weight_grams = v; }, { inputmode: 'numeric', maxlength: 9, error: err.weight_grams })),
        cell(stock),
        h('td', {}, [active]),
        h('td', {}, [remove]),
      ]);
    });
    return h('div', { class: 'a-pform__scroll' }, [h('table', { class: 'a-pform__table' }, [h('caption', { class: 'c-sr-only' }, 'Sizes of this product'), h('thead', {}, [head]), h('tbody', {}, body)])]);
  }

  function render() {
    el.replaceChildren(colorBlock(), sizeBlock(), h('h3', { class: 'a-pform__subhead' }, 'Size table'), table());
  }
  render();
  changed();

  return {
    el,
    getValue: () => ({
      colors: colorList.map(({ id, name, slug, swatch_hex: hex }) => ({ id, name, slug, swatch_hex: hex })),
      variants: rows.map((r) => ({ id: r.id, sku: r.sku, color: r.color, size: r.size, price: r.price, weight_grams: r.weight_grams, opening_stock: r.opening_stock, is_active: r.is_active !== false })),
    }),
    setErrors(colorsErr = [], variantsErr = []) {
      colorErrors = Array.isArray(colorsErr) ? colorsErr : [];
      rowErrors = Array.isArray(variantsErr) ? variantsErr : [];
      render();
    },
  };
}

// END OF FILE
