// @path: tests/unit/product-model.test.js
import { describe, expect, it } from 'vitest';
import { currentPriceMinor, discountPercent, minorToRupees, rupeesToMinor, stateOf, validateProduct } from '../../src/admin/lib/product-model.js';

const TAX = '11111111-1111-4111-8111-111111111111';
const CAT = '22222222-2222-4222-8222-222222222222';
const base = { name: 'Linen Shirt', base_price: '1299', tax_class_id: TAX, category_ids: [CAT] };

describe('rupees and paise', () => {
  it('turns rupees into whole paise', () => {
    expect(rupeesToMinor('1299')).toBe(129900);
    expect(rupeesToMinor('1,299.5')).toBe(129950);
    expect(rupeesToMinor('0.07')).toBe(7);
    expect(rupeesToMinor('19.99')).toBe(1999);
  });
  it('refuses bad amounts', () => {
    expect(rupeesToMinor('')).toBeNull();
    expect(rupeesToMinor('-5')).toBeNull();
    expect(rupeesToMinor('1.234')).toBeNull();
    expect(rupeesToMinor('abc')).toBeNull();
  });
  it('shows paise as rupees', () => {
    expect(minorToRupees(129950)).toBe('1299.50');
    expect(minorToRupees(5)).toBe('0.05');
    expect(minorToRupees(-1)).toBe('');
  });
});

describe('validateProduct', () => {
  it('accepts a simple product and makes the slug', () => {
    const r = validateProduct(base);
    expect(r.ok).toBe(true);
    expect(r.value.slug).toBe('linen-shirt');
    expect(r.value.base_price_minor).toBe(129900);
    expect(r.value.status).toBe('draft');
    expect(r.value.sale_price_minor).toBeNull();
  });
  it('needs a name and a price', () => {
    const r = validateProduct({});
    expect(r.ok).toBe(false);
    expect(r.errors.name).toBeTruthy();
    expect(r.errors.base_price).toBeTruthy();
  });
  it('refuses a price of 0', () => {
    expect(validateProduct({ ...base, base_price: '0' }).errors.base_price).toBeTruthy();
  });
  it('refuses a taken slug', () => {
    expect(validateProduct(base, { takenSlugs: ['linen-shirt'] }).errors.slug).toBeTruthy();
  });
  it('needs a tax class and a category to publish', () => {
    const r = validateProduct({ name: 'A', base_price: '10', status: 'published' });
    expect(r.errors.tax_class_id).toBeTruthy();
    expect(r.errors.category_ids).toBeTruthy();
    expect(validateProduct({ ...base, status: 'published' }).ok).toBe(true);
  });
  it('checks the sale price and window', () => {
    const sale = { ...base, sale_price: '999', sale_start: '2026-12-01T10:00', sale_end: '2026-12-10T10:00' };
    const ok = validateProduct(sale);
    expect(ok.ok).toBe(true);
    expect(ok.value.sale_price_minor).toBe(99900);
    expect(validateProduct({ ...sale, sale_price: '1299' }).errors.sale_price).toBeTruthy();
    expect(validateProduct({ ...sale, sale_end: '2026-11-01T10:00' }).errors.sale_end).toBeTruthy();
    expect(validateProduct({ ...sale, sale_start: '' }).errors.sale_start).toBeTruthy();
  });
  it('refuses sale dates without a sale price', () => {
    expect(validateProduct({ ...base, sale_start: '2026-12-01T10:00' }).errors.sale_price).toBeTruthy();
  });
  it('drops sale dates when there is no sale', () => {
    const r = validateProduct(base);
    expect(r.value.sale_start).toBeNull();
    expect(r.value.sale_end).toBeNull();
  });
  it('checks lengths and lists', () => {
    expect(validateProduct({ ...base, name: 'x'.repeat(201) }).errors.name).toBeTruthy();
    expect(validateProduct({ ...base, meta_title: 'x'.repeat(161) }).errors.meta_title).toBeTruthy();
    expect(validateProduct({ ...base, category_ids: ['nope'] }).errors.category_ids).toBeTruthy();
    expect(validateProduct({ ...base, related_ids: [CAT] }, { id: CAT }).errors.related_ids).toBeTruthy();
  });
});

describe('state and price now', () => {
  const now = new Date('2026-11-11T10:00:00Z');
  it('tells how the shop treats a product', () => {
    expect(stateOf({ status: 'draft' }, now)).toBe('draft');
    expect(stateOf({ status: 'archived' }, now)).toBe('archived');
    expect(stateOf({ status: 'published', deleted_at: '2026-01-01' }, now)).toBe('deleted');
    expect(stateOf({ status: 'published', publish_at: '2026-12-01T00:00:00Z' }, now)).toBe('scheduled');
    expect(stateOf({ status: 'published', publish_at: '2026-01-01T00:00:00Z' }, now)).toBe('live');
    expect(stateOf({ status: 'published' }, now)).toBe('live');
  });
  it('uses the sale price only inside its window', () => {
    const p = { base_price_minor: 100000, sale_price_minor: 80000, sale_start: '2026-11-10T00:00:00Z', sale_end: '2026-11-12T00:00:00Z' };
    expect(currentPriceMinor(p, now)).toBe(80000);
    expect(discountPercent(p, now)).toBe(20);
    expect(currentPriceMinor(p, new Date('2026-11-13T00:00:00Z'))).toBe(100000);
    expect(discountPercent(p, new Date('2026-11-13T00:00:00Z'))).toBe(0);
    expect(currentPriceMinor({ base_price_minor: 5 }, now)).toBe(5);
  });
});

// END OF FILE
