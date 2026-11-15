/**
 * filter-panel.js (PLAN_P3 file 012): price, size, color, fit and availability filters (D28).
 * - createFilterPanel(): the form. It reports a full filter set through onChange and never loads data itself.
 * - createResponsiveFilters(): puts that form in a sidebar on wide screens and in a drawer on narrow ones.
 * Filters are plain values (see ListingFilters in src/pages/lib/listing-state.js); the page keeps them in the URL.
 */
import { h } from '../core/dom.js';
import { createDrawer } from './drawer.js';
import { MINOR_PER_MAJOR } from '../pages/lib/listing-state.js';
import '../styles/components/basics.css';
import '../styles/components/filter-panel.css';

/** Wide-screen breakpoint. Keep the same value in src/styles/pages/listing.css. */
export const FILTER_SIDEBAR_QUERY = '(min-width: 64em)';

const HEX_RE = /^#[0-9a-f]{3,8}$/i;
let counter = 0;

/** @typedef {{ sizes: string[], colors: { slug: string, name: string, swatch_hex?: string|null }[], fits: string[], priceMin: number|null, priceMax: number|null }} FilterOptions */

const unique = (list) => [...new Set(list)];

function checkbox(group, value, label, checked, extra = []) {
  const input = h('input', { class: 'c-filter-panel__input', type: 'checkbox', name: group, value, checked });
  return h('label', { class: ['c-filter-panel__option', `c-filter-panel__option--${group}`] }, [input, ...extra, h('span', { class: 'c-filter-panel__text' }, label)]);
}

/**
 * @param {{ options?: FilterOptions, filters?: import('../pages/lib/listing-state.js').ListingFilters,
 *           onChange?: (filters: object) => void, onClear?: () => void, onDone?: () => void }} [config]
 */
export function createFilterPanel({ options, filters, onChange, onClear, onDone } = {}) {
  counter += 1;
  const uid = `sf-filter-${counter}`;
  let opts = normalizeOptions(options);
  let current = normalizeFilters(filters);

  const form = h('form', { class: 'c-filter-panel__form', 'aria-label': 'Filters', novalidate: true });
  form.addEventListener('submit', (e) => e.preventDefault());
  const clearButton = h('button', { class: 'c-button c-button--secondary c-filter-panel__clear', type: 'button' }, 'Clear all filters');
  const doneButton = h('button', { class: 'c-button c-button--primary c-filter-panel__done', type: 'button' }, 'Show results');
  const el = h('div', { class: 'c-filter-panel' }, [form]);

  clearButton.addEventListener('click', () => onClear?.());
  doneButton.addEventListener('click', () => onDone?.());

  function normalizeOptions(o) {
    return {
      sizes: Array.isArray(o?.sizes) ? o.sizes : [],
      colors: Array.isArray(o?.colors) ? o.colors : [],
      fits: Array.isArray(o?.fits) ? o.fits : [],
      priceMin: Number.isFinite(o?.priceMin) ? o.priceMin : null,
      priceMax: Number.isFinite(o?.priceMax) ? o.priceMax : null,
    };
  }

  function normalizeFilters(f) {
    return {
      size: [...(f?.size ?? [])],
      color: [...(f?.color ?? [])],
      fit: [...(f?.fit ?? [])],
      priceMin: Number.isFinite(f?.priceMin) ? f.priceMin : null,
      priceMax: Number.isFinite(f?.priceMax) ? f.priceMax : null,
      inStock: Boolean(f?.inStock),
    };
  }

  const toRupees = (minor) => (Number.isFinite(minor) ? String(Math.floor(minor / MINOR_PER_MAJOR)) : '');

  function fieldset(legend, children, name) {
    return h('fieldset', { class: ['c-filter-panel__group', `c-filter-panel__group--${name}`] }, [h('legend', { class: 'c-filter-panel__legend' }, legend), ...children]);
  }

  function build() {
    const groups = [];

    // Price: whole rupees in the boxes, minor units in the state.
    const minInput = h('input', { class: 'c-filter-panel__number', id: `${uid}-min`, name: 'min', type: 'number', inputmode: 'numeric', min: '0', step: '1', placeholder: toRupees(opts.priceMin) || 'Min', value: toRupees(current.priceMin) });
    const maxInput = h('input', { class: 'c-filter-panel__number', id: `${uid}-max`, name: 'max', type: 'number', inputmode: 'numeric', min: '0', step: '1', placeholder: toRupees(opts.priceMax) || 'Max', value: toRupees(current.priceMax) });
    const priceError = h('p', { class: 'c-filter-panel__error', id: `${uid}-price-error`, role: 'alert', hidden: true }, '');
    groups.push(
      fieldset(
        'Price (\u20B9)',
        [
          h('div', { class: 'c-filter-panel__price' }, [
            h('label', { class: 'c-filter-panel__price-field', for: `${uid}-min` }, [h('span', { class: 'c-filter-panel__price-label' }, 'Minimum'), minInput]),
            h('label', { class: 'c-filter-panel__price-field', for: `${uid}-max` }, [h('span', { class: 'c-filter-panel__price-label' }, 'Maximum'), maxInput]),
          ]),
          priceError,
        ],
        'price',
      ),
    );

    const sizes = unique([...opts.sizes, ...current.size]);
    if (sizes.length) {
      groups.push(fieldset('Size', [h('div', { class: 'c-filter-panel__chips' }, sizes.map((s) => checkbox('size', s, s, current.size.includes(s))))], 'size'));
    }

    const colorBySlug = new Map(opts.colors.map((c) => [c.slug, c]));
    for (const slug of current.color) if (!colorBySlug.has(slug)) colorBySlug.set(slug, { slug, name: slug });
    if (colorBySlug.size) {
      const items = [...colorBySlug.values()].map((c) => {
        const swatch = h('span', { class: 'c-filter-panel__swatch', 'aria-hidden': 'true' });
        if (typeof c.swatch_hex === 'string' && HEX_RE.test(c.swatch_hex)) swatch.style.setProperty('--swatch', c.swatch_hex);
        return checkbox('color', c.slug, c.name || c.slug, current.color.includes(c.slug), [swatch]);
      });
      groups.push(fieldset('Color', [h('div', { class: 'c-filter-panel__list' }, items)], 'color'));
    }

    const fits = unique([...opts.fits, ...current.fit]);
    if (fits.length) {
      groups.push(fieldset('Fit', [h('div', { class: 'c-filter-panel__list' }, fits.map((f) => checkbox('fit', f, f, current.fit.includes(f))))], 'fit'));
    }

    groups.push(fieldset('Availability', [checkbox('stock', '1', 'In stock only', current.inStock)], 'stock'));

    form.replaceChildren(...groups, h('div', { class: 'c-filter-panel__footer' }, [clearButton, doneButton]));
    form._priceError = priceError;
    form._minInput = minInput;
    form._maxInput = maxInput;
    syncClear();
  }

  function readFilters() {
    const f = normalizeFilters(null);
    for (const input of form.querySelectorAll('input[type="checkbox"]:checked')) {
      if (input.name === 'size') f.size.push(input.value);
      else if (input.name === 'color') f.color.push(input.value);
      else if (input.name === 'fit') f.fit.push(input.value);
      else if (input.name === 'stock') f.inStock = true;
    }
    const min = form._minInput.value.trim();
    const max = form._maxInput.value.trim();
    f.priceMin = /^\d{1,9}$/.test(min) ? Number(min) * MINOR_PER_MAJOR : null;
    f.priceMax = /^\d{1,9}$/.test(max) ? Number(max) * MINOR_PER_MAJOR : null;
    return f;
  }

  function activeCount(f) {
    return (f.size.length ? 1 : 0) + (f.color.length ? 1 : 0) + (f.fit.length ? 1 : 0) + (f.priceMin !== null || f.priceMax !== null ? 1 : 0) + (f.inStock ? 1 : 0);
  }

  function syncClear() {
    clearButton.disabled = activeCount(current) === 0;
  }

  function showPriceError(message) {
    const box = form._priceError;
    box.textContent = message;
    box.hidden = !message;
    form._minInput.setAttribute('aria-invalid', message ? 'true' : 'false');
    form._maxInput.setAttribute('aria-invalid', message ? 'true' : 'false');
    if (message) form._minInput.setAttribute('aria-describedby', box.id);
    else form._minInput.removeAttribute('aria-describedby');
  }

  form.addEventListener('change', () => {
    const next = readFilters();
    if (next.priceMin !== null && next.priceMax !== null && next.priceMin > next.priceMax) {
      showPriceError('The minimum price is higher than the maximum price.');
      return;
    }
    showPriceError('');
    current = next;
    syncClear();
    onChange?.({ ...next });
  });

  build();

  return {
    el,
    /** New choices for the panel (for example after the category changed). */
    setOptions(next) {
      opts = normalizeOptions(next);
      build();
    },
    /** Show filters that changed somewhere else (URL, Clear all). Does nothing when the filters are already shown. */
    setFilters(next) {
      const incoming = normalizeFilters(next);
      // No change means no rebuild, so a keyboard user keeps their place after ticking a box.
      if (JSON.stringify(incoming) === JSON.stringify(current)) return;
      current = incoming;
      build();
    },
    /** Label of the "Show results" button used in the drawer. */
    setResultCount(total) {
      const n = Number.isInteger(total) ? total : null;
      doneButton.textContent = n === null ? 'Show results' : n === 1 ? 'Show 1 product' : `Show ${n} products`;
    },
    setDrawerMode(on) {
      el.classList.toggle('c-filter-panel--drawer', Boolean(on));
    },
  };
}

/**
 * Sidebar on wide screens, drawer on narrow ones. The same panel element moves between them.
 * @param {{ panel: ReturnType<typeof createFilterPanel>, sidebar: HTMLElement, query?: string }} config
 * @returns {{ open: () => void, close: () => void, isDrawerMode: () => boolean, destroy: () => void }}
 */
export function createResponsiveFilters({ panel, sidebar, query = FILTER_SIDEBAR_QUERY }) {
  const mq = window.matchMedia(query);
  const drawer = createDrawer({ label: 'Filters', side: 'right' });
  panel.el.querySelector('.c-filter-panel__done')?.addEventListener('click', () => drawer.close());

  function place() {
    if (mq.matches) {
      drawer.close();
      panel.setDrawerMode(false);
      sidebar.hidden = false;
      sidebar.replaceChildren(panel.el);
    } else {
      panel.setDrawerMode(true);
      sidebar.hidden = true;
      drawer.setContent(panel.el);
    }
  }
  mq.addEventListener('change', place);
  place();

  return {
    open() {
      if (!mq.matches) drawer.open();
    },
    close() {
      drawer.close();
    },
    isDrawerMode: () => !mq.matches,
    destroy() {
      mq.removeEventListener('change', place);
      drawer.destroy();
    },
  };
}

// END OF FILE
