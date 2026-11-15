// @path: tests/unit/section-model.test.js
import { describe, expect, it } from 'vitest';
import {
  cleanType,
  fieldsFor,
  formFromSection,
  isDrawnByShop,
  moveInOrder,
  sectionTypeLabel,
  validateBanner,
  validateBar,
  validateSection,
  windowWords,
} from '../../src/admin/lib/section-model.js';

describe('section-model: types', () => {
  it('only knows the five storefront types', () => {
    expect(cleanType('hero')).toBe('hero');
    expect(cleanType('collection_row')).toBeNull();
    expect(isDrawnByShop('category_grid')).toBe(false);
    expect(fieldsFor('nope')).toEqual([]);
    expect(sectionTypeLabel('collection_row')).toBe('Not drawn by the shop');
  });
});

describe('section-model: validateSection', () => {
  it('accepts a good hero, keeps clean values and keeps stored pictures', () => {
    const r = validateSection({ type: 'hero', heading: ' Spring  edit ', cta_label: 'Shop now', cta_url: '/shop' }, { images: { desktop: '/brand/hero-desktop.jpg' }, junk: 1 });
    expect(r.ok).toBe(true);
    expect(r.value.config.heading).toBe('Spring edit');
    expect(r.value.config.cta_url).toBe('/shop');
    expect(r.value.config.images).toEqual({ desktop: '/brand/hero-desktop.jpg' });
    expect(r.value.config.junk).toBeUndefined();
  });

  it('refuses a bad type, unsafe link, half button', () => {
    expect(validateSection({ type: 'script' }).ok).toBe(false);
    expect(validateSection({ type: 'hero', cta_label: 'Go', cta_url: 'javascript:alert(1)' }).errors.cta_url).toBeTruthy();
    expect(validateSection({ type: 'hero', cta_label: 'Go', cta_url: '' }).errors.cta_url).toBeTruthy();
  });

  it('needs a collection slug for a featured collection and checks the limit', () => {
    expect(validateSection({ type: 'featured_collection', slug: '' }).errors.slug).toBeTruthy();
    expect(validateSection({ type: 'featured_collection', slug: 'summer-edit', limit: '13' }).errors.limit).toBeTruthy();
    const r = validateSection({ type: 'featured_collection', slug: 'summer-edit', limit: '6', heading: 'Picks' });
    expect(r.ok).toBe(true);
    expect(r.value.config).toEqual({ heading: 'Picks', slug: 'summer-edit', limit: 6 });
    expect(validateSection({ type: 'exploring', limit: '9' }).errors.limit).toBeTruthy();
  });

  it('a banner needs a picture or heading, and a description with a picture', () => {
    expect(validateSection({ type: 'banner' }).errors.heading).toBeTruthy();
    expect(validateSection({ type: 'banner', image_url: '/brand/a.jpg', image_alt: '' }).errors.image_alt).toBeTruthy();
    expect(validateSection({ type: 'banner', image_url: '/brand/a.jpg', image_alt: 'A coat' }).ok).toBe(true);
  });

  it('shows stored settings in the form', () => {
    const f = formFromSection({ type: 'new_arrivals', config: { heading: 'New', limit: 4 } });
    expect(f.heading).toBe('New');
    expect(f.limit).toBe('4');
    expect(formFromSection({ type: 'old_thing', config: null }).type).toBe('hero');
  });
});

describe('section-model: banners and bars', () => {
  it('checks a promotional banner', () => {
    expect(validateBanner({ placement: 'home_promo', title: 'Sale', link_url: '/sale' }).ok).toBe(true);
    expect(validateBanner({ placement: 'Home Promo', title: 'x' }).errors.placement).toBeTruthy();
    expect(validateBanner({ placement: 'home_promo' }).errors.title).toBeTruthy();
    expect(validateBanner({ placement: 'home_promo', image_path: 'banners/a.webp', alt_text: '' }).errors.alt_text).toBeTruthy();
    expect(validateBanner({ placement: 'home_promo', title: 'x', link_url: 'http://x.com' }).errors.link_url).toBeTruthy();
    expect(validateBanner({ placement: 'home_promo', title: 'x', publish_at: '2026-12-02T10:00', unpublish_at: '2026-12-01T10:00' }).errors.unpublish_at).toBeTruthy();
  });

  it('checks an announcement bar', () => {
    expect(validateBar({ message: '' }).ok).toBe(false);
    expect(validateBar({ message: 'Free delivery', link_url: '/shop' }).ok).toBe(true);
    expect(validateBar({ message: 'Hi', link_url: 'javascript:alert(1)' }).errors.link_url).toBeTruthy();
    expect(validateBar({ message: 'Hi', starts_at: '2026-12-02T10:00', ends_at: '2026-12-01T10:00' }).errors.ends_at).toBeTruthy();
  });
});

describe('section-model: order and window', () => {
  it('moves an item and stops at the ends', () => {
    expect(moveInOrder(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveInOrder(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveInOrder(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
    expect(moveInOrder(['a', 'b'], 'z', 1)).toEqual(['a', 'b']);
  });

  it('describes a time window', () => {
    const now = Date.parse('2026-11-11T00:00:00Z');
    expect(windowWords({ is_active: false }, now)).toBe('Switched off');
    expect(windowWords({ starts_at: '2026-12-01T00:00:00Z' }, now)).toBe('Starts later');
    expect(windowWords({ ends_at: '2026-11-01T00:00:00Z' }, now)).toBe('Ended');
    expect(windowWords({}, now)).toBe('On now');
  });
});
// END OF FILE
