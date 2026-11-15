// @path: tests/unit/catalog-admin-model.test.js
import { describe, expect, it } from 'vitest';
import { deleteBlocker, isAliasSlug, validateCategory, validateCollection, visibilityOf } from '../../src/admin/lib/catalog-admin-model.js';

const P = '11111111-1111-4111-8111-111111111111';
const rows = [{ id: P, parent_id: null }];

describe('validateCategory', () => {
  it('accepts a simple category and makes the slug', () => {
    const r = validateCategory({ name: 'Linen Shirts' });
    expect(r.ok).toBe(true);
    expect(r.value.slug).toBe('linen-shirts');
    expect(r.value.is_active).toBe(true);
    expect(r.value.parent_id).toBeNull();
  });
  it('requires a name', () => expect(validateCategory({ name: ' ' }).errors.name).toBeTruthy());
  it('rejects a taken slug', () => {
    expect(validateCategory({ name: 'Shirts' }, { takenSlugs: ['shirts'] }).errors.slug).toBeTruthy();
  });
  it('accepts a valid parent and blocks a bad one', () => {
    expect(validateCategory({ name: 'X', parent_id: P }, { rows }).ok).toBe(true);
    expect(validateCategory({ name: 'X', parent_id: 'abc' }, { rows }).errors.parent_id).toBeTruthy();
    expect(validateCategory({ name: 'X', parent_id: P }, { rows: [{ id: P, parent_id: 'q' }] }).errors.parent_id).toBeTruthy();
  });
  it('checks SEO and image limits', () => {
    expect(validateCategory({ name: 'X', meta_title: 'a'.repeat(161) }).errors.meta_title).toBeTruthy();
    expect(validateCategory({ name: 'X', meta_description: 'a'.repeat(321) }).errors.meta_description).toBeTruthy();
    expect(validateCategory({ name: 'X', image_path: 'https://evil.example/x.png' }).errors.image_path).toBeTruthy();
  });
  it('turns empty optional text into null', () => {
    expect(validateCategory({ name: 'X', description: '  ' }).value.description).toBeNull();
  });
});

describe('validateCollection', () => {
  it('accepts a manual collection', () => {
    const r = validateCollection({ name: 'Summer Edit' });
    expect(r.ok).toBe(true);
    expect(r.value.type).toBe('manual');
    expect(r.value.publish_at).toBeNull();
  });
  it('rejects an unknown type and a bad date', () => {
    expect(validateCollection({ name: 'X', type: 'weird' }).errors.type).toBeTruthy();
    expect(validateCollection({ name: 'X', publish_at: 'not a date' }).errors.publish_at).toBeTruthy();
  });
  it('stores a valid publish date as ISO', () => {
    expect(validateCollection({ name: 'X', publish_at: '2026-12-01T10:00:00Z' }).value.publish_at).toBe('2026-12-01T10:00:00.000Z');
  });
  it('locks alias slugs', () => {
    expect(validateCollection({ name: 'Sale', slug: 'big-sale' }, { existingSlug: 'sale' }).errors.slug).toBeTruthy();
    expect(validateCollection({ name: 'Sale', slug: 'sale' }, { existingSlug: 'sale' }).ok).toBe(true);
    expect(isAliasSlug('trending')).toBe(true);
    expect(isAliasSlug('summer')).toBe(false);
  });
});

describe('visibilityOf', () => {
  const now = new Date('2026-11-10T00:00:00Z');
  it('orders deleted, hidden, scheduled, live', () => {
    expect(visibilityOf({ deleted_at: 'x', is_active: true }, now)).toBe('deleted');
    expect(visibilityOf({ is_active: false }, now)).toBe('hidden');
    expect(visibilityOf({ is_active: true, publish_at: '2026-12-01T00:00:00Z' }, now)).toBe('scheduled');
    expect(visibilityOf({ is_active: true, publish_at: '2026-01-01T00:00:00Z' }, now)).toBe('live');
    expect(visibilityOf({ is_active: true }, now)).toBe('live');
  });
});

describe('deleteBlocker', () => {
  it('blocks when in use', () => {
    expect(deleteBlocker({ products: 1 })).toContain('1 product uses');
    expect(deleteBlocker({ products: 3 }, 'collection')).toContain('3 products use this collection');
    expect(deleteBlocker({ children: 2 })).toContain('sub-categories');
  });
  it('allows an unused item', () => expect(deleteBlocker({ products: 0, children: 0 })).toBe(''));
});

// END OF FILE
