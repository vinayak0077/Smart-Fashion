import { describe, it, expect } from 'vitest';
import {
  availableFor,
  clampQuantity,
  colorOptions,
  colorQuery,
  compareSizes,
  discountPercent,
  findVariant,
  galleryColor,
  getColors,
  imagesForColor,
  initialSelection,
  maxQuantity,
  missingChoices,
  missingMessage,
  parseColorParam,
  priceFor,
  selectColor,
  sizeOptions,
  slugify,
  stockStatus,
} from '../../src/pages/lib/variant-select.js';

const variants = [
  { id: 'a1', color: 'Indigo', size: 'M', price_minor: 199900, compare_at_minor: 249900, image_url: 'i.jpg' },
  { id: 'a2', color: 'Indigo', size: 'S', price_minor: 199900, compare_at_minor: null, image_url: 'i.jpg' },
  { id: 'a3', color: 'Indigo', size: '30', price_minor: 199900, compare_at_minor: null },
  { id: 'b1', color: 'Navy Blue', size: 'M', price_minor: 219900, compare_at_minor: null, image_url: 'n.jpg' },
];
const stock = { a1: { available: 3 }, a2: { available: 0 }, a3: { available: 20 }, b1: { available: 0 } };

describe('color in the URL', () => {
  it('makes slugs from names', () => {
    expect(slugify('Navy Blue')).toBe('navy-blue');
    expect(slugify('  Off-White! ')).toBe('off-white');
  });
  it('reads a valid ?color= and drops anything else', () => {
    expect(parseColorParam('?color=indigo&x=1')).toBe('indigo');
    expect(parseColorParam('?color=<b>')).toBe('');
    expect(parseColorParam('')).toBe('');
  });
  it('sets and removes color but keeps other keys', () => {
    expect(colorQuery('?a=1&color=x', 'indigo')).toBe('?a=1&color=indigo');
    expect(colorQuery('?color=x', null)).toBe('');
  });
});

describe('colors and the starting selection', () => {
  it('lists each color once, in order', () => {
    expect(getColors(variants).map((c) => c.slug)).toEqual(['indigo', 'navy-blue']);
  });
  it('uses a valid ?color=, selects the only color, otherwise asks the person to choose', () => {
    expect(initialSelection(variants, '?color=navy-blue')).toEqual({ color: 'navy-blue', size: null });
    expect(initialSelection(variants, '?color=nope')).toEqual({ color: null, size: null });
    expect(initialSelection(variants.slice(0, 3), '')).toEqual({ color: 'indigo', size: null });
  });
  it('shows the first color in the gallery while none is chosen', () => {
    expect(galleryColor(variants, { color: null, size: null })).toBe('indigo');
    expect(galleryColor(variants, { color: 'navy-blue', size: null })).toBe('navy-blue');
  });
  it('keeps the size only when the new color has it', () => {
    expect(selectColor(variants, { color: 'indigo', size: 'S' }, 'navy-blue')).toEqual({ color: 'navy-blue', size: null });
    expect(selectColor(variants, { color: 'indigo', size: 'M' }, 'navy-blue')).toEqual({ color: 'navy-blue', size: 'M' });
  });
  it('finds a variant only when both color and size are chosen', () => {
    expect(findVariant(variants, 'indigo', 'M').id).toBe('a1');
    expect(findVariant(variants, null, 'M')).toBeNull();
    expect(findVariant(variants, 'indigo', 'XL')).toBeNull();
  });
});

describe('sizes and stock', () => {
  it('sorts letters, then numbers', () => {
    expect(['30', 'L', 'S', 'XL', 'M', '28'].sort(compareSizes)).toEqual(['S', 'M', 'L', 'XL', '28', '30']);
  });
  it('marks sizes in or out of stock for the chosen color', () => {
    expect(sizeOptions(variants, 'indigo', stock).map((s) => [s.size, s.inStock])).toEqual([
      ['S', false],
      ['M', true],
      ['30', true],
    ]);
  });
  it('never treats unknown stock as in stock', () => {
    expect(availableFor(variants[0], {})).toBeNull();
    expect(sizeOptions(variants, 'indigo', {}).every((s) => s.inStock === false)).toBe(true);
  });
  it('marks colors that have the chosen size', () => {
    expect(colorOptions(variants, 'M', stock).map((c) => c.inStock)).toEqual([true, false]);
  });
  it('describes stock', () => {
    expect(stockStatus(0)).toEqual({ state: 'out', text: 'Out of stock' });
    expect(stockStatus(1).text).toBe('Only 1 left');
    expect(stockStatus(4).text).toBe('Only 4 left');
    expect(stockStatus(9)).toEqual({ state: 'in', text: 'In stock' });
    expect(stockStatus(null).state).toBe('unknown');
  });
});

describe('what is missing and how many can be added', () => {
  it('lists missing choices and words them', () => {
    expect(missingChoices(variants, { color: null, size: null })).toEqual(['color', 'size']);
    expect(missingChoices(variants, { color: 'indigo', size: null })).toEqual(['size']);
    expect(missingChoices(variants, { color: 'indigo', size: 'M' })).toEqual([]);
    expect(missingMessage(['color', 'size'])).toBe('Please choose a color and a size.');
    expect(missingMessage(['size'])).toBe('Please choose a size.');
    expect(missingMessage([])).toBe('');
  });
  it('limits quantity by stock and by the per-line cap', () => {
    expect(maxQuantity(3)).toBe(3);
    expect(maxQuantity(50)).toBe(10);
    expect(maxQuantity(0)).toBe(0);
    expect(maxQuantity(null)).toBe(0);
    expect(clampQuantity(99, 3)).toBe(3);
    expect(clampQuantity(0, 3)).toBe(1);
    expect(clampQuantity(Number.NaN, 3)).toBe(1);
  });
});

describe('price', () => {
  it('works out the discount percentage', () => {
    expect(discountPercent(75000, 100000)).toBe(25);
    expect(discountPercent(100, 100)).toBe(0);
    expect(discountPercent(100, null)).toBe(0);
  });
  it('uses the chosen variant price', () => {
    expect(priceFor({ variants }, variants[0])).toEqual({ price_minor: 199900, compare_at_minor: 249900, from: false, percent: 20 });
  });
  it('shows "from" the lowest price when variants differ', () => {
    const p = priceFor({ variants }, null);
    expect(p.from).toBe(true);
    expect(p.price_minor).toBe(199900);
  });
});

describe('gallery pictures', () => {
  const product = {
    name: 'Shirt',
    variants,
    images: [{ url: 's.jpg', alt: '' }, { url: 'ind.jpg', alt: 'x', color_slug: 'indigo' }, { url: 'nav.jpg', color_slug: 'navy-blue' }],
  };
  it('shows the color pictures plus shared ones, variant picture first', () => {
    expect(imagesForColor(product, 'indigo').map((i) => i.url)).toEqual(['i.jpg', 's.jpg', 'ind.jpg']);
  });
  it('falls back to every picture when none are tagged for the color', () => {
    expect(imagesForColor({ name: 'A', variants: [], images: [{ url: 'q.jpg' }] }, 'red').map((i) => i.url)).toEqual(['q.jpg']);
  });
  it('fills a missing alt text with the product name', () => {
    expect(imagesForColor(product, 'indigo')[1].alt).toBe('Shirt');
  });
});
// END OF FILE
