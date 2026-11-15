/**
 * listing-toolbar.js (PLAN_P3 file 011): the bar above a product grid.
 * Shows the count ("24 of 112"), a sort select and a Filters button with the number of active filters.
 * It only reports what the person chose; the page decides what to load (see src/pages/lib/listing.js).
 */
import { h } from '../core/dom.js';
import '../styles/components/basics.css';
import '../styles/components/listing-toolbar.css';

export const SORT_LABELS = Object.freeze({
  featured: 'Featured',
  newest: 'Newest arrivals',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
  rating: 'Top rated',
});

let counter = 0;

/** "24 of 112 products", "1 product", "No products". */
export function countText(shown, total) {
  const t = Number.isInteger(total) && total >= 0 ? total : 0;
  const s = Number.isInteger(shown) && shown >= 0 ? Math.min(shown, t) : 0;
  if (t === 0) return 'No products';
  if (t === 1) return '1 product';
  return s === t ? `${t} products` : `${s} of ${t} products`;
}

/**
 * @param {{ sort?: string, sorts?: string[], showSort?: boolean, showFilters?: boolean,
 *           onSortChange?: (sort: string) => void, onFilterClick?: () => void }} [options]
 * @returns {{ el: HTMLElement, setCount: (shown: number, total: number) => void, setSort: (sort: string) => void,
 *             setFilterCount: (n: number) => void, setBusy: (busy: boolean) => void, filterButton: HTMLButtonElement|null }}
 */
export function createListingToolbar({
  sort = 'featured',
  sorts = Object.keys(SORT_LABELS),
  showSort = true,
  showFilters = true,
  onSortChange,
  onFilterClick,
} = {}) {
  counter += 1;
  const selectId = `sf-listing-sort-${counter}`;
  const validSorts = sorts.filter((s) => Object.hasOwn(SORT_LABELS, s));

  const count = h('p', { class: 'c-listing-toolbar__count', role: 'status', 'aria-live': 'polite' }, '');
  const controls = h('div', { class: 'c-listing-toolbar__controls' });

  let filterButton = null;
  let badge = null;
  if (showFilters) {
    badge = h('span', { class: 'c-listing-toolbar__badge', hidden: true }, '');
    filterButton = h(
      'button',
      { class: 'c-button c-button--secondary c-listing-toolbar__filters', type: 'button', 'aria-haspopup': 'dialog' },
      ['Filters', badge],
    );
    filterButton.addEventListener('click', () => onFilterClick?.());
    controls.append(filterButton);
  }

  let select = null;
  if (showSort && validSorts.length) {
    select = h(
      'select',
      { class: 'c-listing-toolbar__select', id: selectId },
      validSorts.map((value) => h('option', { value }, SORT_LABELS[value])),
    );
    select.value = validSorts.includes(sort) ? sort : validSorts[0];
    select.addEventListener('change', () => onSortChange?.(select.value));
    controls.append(
      h('div', { class: 'c-listing-toolbar__sort' }, [
        h('label', { class: 'c-listing-toolbar__label', for: selectId }, 'Sort by'),
        select,
      ]),
    );
  }

  const el = h('div', { class: 'c-listing-toolbar' }, [count, controls]);

  return {
    el,
    filterButton,
    setCount(shown, total) {
      count.textContent = countText(shown, total);
    },
    setSort(value) {
      if (select && validSorts.includes(value)) select.value = value;
    },
    setFilterCount(n) {
      if (!filterButton || !badge) return;
      const active = Number.isInteger(n) && n > 0 ? n : 0;
      badge.hidden = active === 0;
      badge.textContent = active ? String(active) : '';
      filterButton.setAttribute('aria-label', active ? `Filters, ${active} active` : 'Filters');
    },
    setBusy(busy) {
      el.setAttribute('aria-busy', busy ? 'true' : 'false');
      if (select) select.disabled = Boolean(busy);
    },
  };
}

// END OF FILE
