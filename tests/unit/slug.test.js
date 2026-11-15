// @path: tests/unit/slug.test.js
import { describe, expect, it } from 'vitest';
import { ALIAS_COLLECTION_SLUGS, isValidSlug, slugError, slugify, uniqueSlug } from '../../src/admin/lib/slug.js';

describe('slugify', () => {
  it('makes lowercase hyphen words', () => {
    expect(slugify("Men's Shirts & Tees")).toBe('mens-shirts-tees');
    expect(slugify('  Café  Collection ')).toBe('cafe-collection');
  });
  it('handles empty and symbol-only input', () => {
    expect(slugify('')).toBe('');
    expect(slugify(null)).toBe('');
    expect(slugify('!!!')).toBe('');
  });
  it('caps the length with no trailing hyphen', () => {
    const out = slugify(`${'a'.repeat(79)} b`);
    expect(out.length).toBeLessThanOrEqual(80);
    expect(out.endsWith('-')).toBe(false);
  });
});

describe('isValidSlug and slugError', () => {
  it('accepts good slugs', () => {
    expect(isValidSlug('new-arrivals')).toBe(true);
    expect(slugError('shirts-2')).toBe('');
  });
  it('rejects bad slugs', () => {
    for (const bad of ['', 'A', 'a--b', '-a', 'a-', 'a b', 'a_b']) expect(isValidSlug(bad)).toBe(false);
    expect(slugError('')).not.toBe('');
    expect(slugError('Bad Slug')).not.toBe('');
  });
});

describe('uniqueSlug', () => {
  it('adds a number when taken', () => {
    expect(uniqueSlug('Shirts', [])).toBe('shirts');
    expect(uniqueSlug('Shirts', ['shirts'])).toBe('shirts-2');
    expect(uniqueSlug('Shirts', ['shirts', 'shirts-2'])).toBe('shirts-3');
  });
  it('falls back to "item"', () => {
    expect(uniqueSlug('???', [])).toBe('item');
  });
});

describe('aliases', () => {
  it('lists the four storefront alias collections', () => {
    expect(ALIAS_COLLECTION_SLUGS).toEqual(['new-arrivals', 'sale', 'trending', 'featured']);
  });
});

// END OF FILE
