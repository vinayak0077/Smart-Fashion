// @path: tests/unit/product-images-model.test.js
import { describe, expect, it } from 'vitest';
import { checkSourceFile, checkSourceSize, moveImage, renumber, storagePath, targetSizes, validateImages } from '../../src/admin/lib/product-images-model.js';

describe('source checks', () => {
  it('allows jpg, png and webp up to 10 MB', () => {
    expect(checkSourceFile({ type: 'image/jpeg', size: 1000 })).toBe('');
    expect(checkSourceFile({ type: 'image/gif', size: 1000 })).toBeTruthy();
    expect(checkSourceFile({ type: 'image/png', size: 11 * 1024 * 1024 })).toBeTruthy();
    expect(checkSourceFile({ type: 'image/png', size: 0 })).toBeTruthy();
    expect(checkSourceFile(null)).toBeTruthy();
  });
  it('needs at least 480 pixels', () => {
    expect(checkSourceSize(480, 600)).toBe('');
    expect(checkSourceSize(400, 600)).toBeTruthy();
    expect(checkSourceSize(0, 0)).toBeTruthy();
  });
});

describe('sizes and paths', () => {
  it('makes three sizes with the same shape', () => {
    const s = targetSizes(3200, 4000);
    expect(s.map((x) => x.width)).toEqual([480, 960, 1600]);
    expect(s[0].height).toBe(600);
    expect(s[2].height).toBe(2000);
  });
  it('never makes a picture bigger than the source', () => {
    const s = targetSizes(1000, 1000);
    expect(s.map((x) => x.width)).toEqual([480, 960, 1000]);
    expect(s[2].key).toBe('path_1600');
  });
  it('keeps paths in the product folder', () => {
    expect(storagePath('p1', 'i1', 480)).toBe('products/p1/i1-480.webp');
  });
});

describe('order and alt text', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('renumbers and moves', () => {
    expect(renumber(list).map((x) => x.sort_order)).toEqual([0, 1, 2]);
    expect(moveImage(list, 2, 0).map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(moveImage(list, 0, 9).map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect(moveImage(list, 5, 0).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('needs alt text and a real colour', () => {
    const r = validateImages([{ alt_text: '  ' }, { alt_text: 'Front view', color: 'green' }, { alt_text: 'Back', color: 'red' }], { colorSlugs: ['red'] });
    expect(r.ok).toBe(false);
    expect(r.errors[0].alt_text).toBeTruthy();
    expect(r.errors[1].color).toBeTruthy();
    expect(r.errors[2]).toEqual({});
  });
  it('limits the count and can need one picture', () => {
    expect(validateImages(Array.from({ length: 13 }, () => ({ alt_text: 'x' }))).message).toBeTruthy();
    expect(validateImages([], { requireOne: true }).ok).toBe(false);
    expect(validateImages([], {}).ok).toBe(true);
  });
});

// END OF FILE
