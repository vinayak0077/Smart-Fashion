// @path: tests/unit/variant-model.test.js
import { describe, expect, it } from 'vitest';
import { buildVariantMatrix, makeSku, toFormRow, validateColors, validateVariants } from '../../src/admin/lib/variant-model.js';

describe('validateColors', () => {
  it('makes slugs and keeps order', () => {
    const r = validateColors([{ name: 'Navy Blue', swatch_hex: '#112233' }, { name: 'Olive' }]);
    expect(r.ok).toBe(true);
    expect(r.value[0].slug).toBe('navy-blue');
    expect(r.value[1].sort_order).toBe(1);
  });
  it('refuses empty, duplicate and bad samples', () => {
    expect(validateColors([{ name: '' }]).ok).toBe(false);
    expect(validateColors([{ name: 'Red' }, { name: 'red' }]).ok).toBe(false);
    expect(validateColors([{ name: 'Red', swatch_hex: 'red' }]).errors[0].swatch_hex).toBeTruthy();
  });
});

describe('makeSku and the matrix', () => {
  it('makes clean SKUs', () => {
    expect(makeSku('SF-SHIRT', 'Navy Blue', 'M')).toBe('SF-SHIRT-NAVY-BLUE-M');
    expect(makeSku('', 'Red', 'XL')).toBe('RED-XL');
  });
  it('adds only the missing colour and size rows', () => {
    const colors = [{ name: 'Red', slug: 'red' }, { name: 'Blue', slug: 'blue' }];
    const first = buildVariantMatrix(colors, ['S', 'M'], [], { skuPrefix: 'T' });
    expect(first).toHaveLength(4);
    const again = buildVariantMatrix(colors, ['S', 'M', 'L'], first, { skuPrefix: 'T' });
    expect(again).toHaveLength(6);
    expect(again[0].sku).toBe('T-RED-S');
  });
});

describe('validateVariants', () => {
  const ok = [{ sku: 'A-1', color: 'red', size: 'M', price: '', weight_grams: '', opening_stock: '5' }];
  const ctx = { colorSlugs: ['red', 'blue'] };
  it('accepts a good row', () => {
    const r = validateVariants(ok, ctx);
    expect(r.ok).toBe(true);
    expect(r.value[0].opening_stock).toBe(5);
    expect(r.value[0].price_override_minor).toBeNull();
  });
  it('turns a price override into paise', () => {
    expect(validateVariants([{ ...ok[0], price: '1499.5' }], ctx).value[0].price_override_minor).toBe(149950);
  });
  it('refuses duplicates, unknown colours and negative stock', () => {
    expect(validateVariants([ok[0], { ...ok[0] }], ctx).ok).toBe(false);
    expect(validateVariants([ok[0], { ...ok[0], sku: 'A-2' }], ctx).errors[1].size).toBeTruthy();
    expect(validateVariants([{ ...ok[0], color: 'green' }], ctx).errors[0].color).toBeTruthy();
    expect(validateVariants([{ ...ok[0], opening_stock: '-1' }], ctx).errors[0].opening_stock).toBeTruthy();
    expect(validateVariants([{ ...ok[0], sku: '' }], ctx).errors[0].sku).toBeTruthy();
  });
  it('refuses a SKU used by another product, ignoring capitals', () => {
    expect(validateVariants(ok, { ...ctx, takenSkus: ['a-1'] }).errors[0].sku).toBeTruthy();
  });
  it('needs one active size when publishing', () => {
    expect(validateVariants([], { ...ctx, requireOne: true }).message).toBeTruthy();
    expect(validateVariants([{ ...ok[0], is_active: false }], { ...ctx, requireOne: true }).ok).toBe(false);
  });
  it('shows a saved variant as form text', () => {
    const row = toFormRow({ id: 'v', sku: 'S', size: 'M', color_id: 'c1', price_override_minor: 150000, weight_grams: 300 }, { c1: 'red' });
    expect(row.color).toBe('red');
    expect(row.price).toBe('1500.00');
  });
});

// END OF FILE
