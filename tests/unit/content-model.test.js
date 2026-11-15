// @path: tests/unit/content-model.test.js
import { describe, expect, it } from 'vitest';
import {
  allowedMoves,
  canMove,
  checkImage,
  checkImagePath,
  checkLink,
  checkPublishTime,
  checkSlug,
  checkText,
  cleanFilter,
  contentState,
  contentStateLabel,
  scheduleWords,
  slugFromTitle,
  toLocalInput,
} from '../../src/admin/lib/content-model.js';

describe('content-model: states and moves', () => {
  it('allows the right moves', () => {
    expect(allowedMoves('draft')).toEqual(['published', 'archived']);
    expect(allowedMoves('published')).toEqual(['draft', 'archived']);
    expect(allowedMoves('archived')).toEqual(['draft']);
    expect(allowedMoves('nonsense')).toEqual([]);
    expect(canMove('archived', 'published')).toBe(false);
  });

  it('works out "scheduled" from a future publish time', () => {
    const now = Date.parse('2026-11-11T00:00:00Z');
    expect(contentState({ status: 'published', publish_at: '2026-12-01T00:00:00Z' }, now)).toBe('scheduled');
    expect(contentState({ status: 'published', publish_at: '2026-11-01T00:00:00Z' }, now)).toBe('published');
    expect(contentState({ status: 'published', publish_at: null }, now)).toBe('published');
    expect(contentState({ status: 'archived' }, now)).toBe('archived');
    expect(contentState({ status: 'whatever' }, now)).toBe('draft');
    expect(contentStateLabel('scheduled')).toBe('Scheduled');
  });

  it('describes the publish time in words', () => {
    const now = Date.parse('2026-11-11T00:00:00Z');
    expect(scheduleWords({ status: 'published', publish_at: '2026-12-01T00:00:00Z' }, now)).toContain('Goes live on');
    expect(scheduleWords({ status: 'published', publish_at: '2026-11-01T00:00:00Z' }, now)).toContain('Live since');
    expect(scheduleWords({ status: 'draft', publish_at: '2026-12-01T00:00:00Z' }, now)).toBe('');
  });

  it('cleans a filter', () => {
    expect(cleanFilter('draft')).toBe('draft');
    expect(cleanFilter('x')).toBe('all');
  });
});

describe('content-model: text, slug, links, images', () => {
  it('checks text length', () => {
    expect(checkText('  Hello   world ', { label: 'Title', min: 1, max: 20 })).toEqual({ ok: true, value: 'Hello world', error: null });
    expect(checkText('', { label: 'Title', min: 1, max: 20 }).error).toBe('Title is required.');
    expect(checkText('x'.repeat(21), { label: 'Title', min: 1, max: 20 }).ok).toBe(false);
  });

  it('checks and makes slugs', () => {
    expect(checkSlug('Spring-Guide').value).toBe('spring-guide');
    expect(checkSlug('spring guide').ok).toBe(false);
    expect(checkSlug('').ok).toBe(false);
    expect(slugFromTitle('  Café Style: Spring 2026! ')).toBe('cafe-style-spring-2026');
  });

  it('accepts safe links and refuses unsafe ones', () => {
    expect(checkLink('/shop').ok).toBe(true);
    expect(checkLink('https://example.com/a').external).toBe(true);
    expect(checkLink('').ok).toBe(true);
    expect(checkLink('', { required: true }).ok).toBe(false);
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'http://example.com', '//evil.com', '/a b', 'shop']) {
      expect(checkLink(bad).ok).toBe(false);
    }
  });

  it('checks image addresses', () => {
    expect(checkImage('/brand/hero.jpg').ok).toBe(true);
    expect(checkImage('https://cdn.example.com/a/b.webp').ok).toBe(true);
    expect(checkImage('javascript:alert(1)').ok).toBe(false);
    expect(checkImage('/brand/hero.txt').ok).toBe(false);
    expect(checkImage('', { required: true }).ok).toBe(false);
  });
});

describe('content-model: stored picture paths', () => {
  it('accepts storage paths and refuses the rest', () => {
    expect(checkImagePath('articles/spring/cover-960.webp').ok).toBe(true);
    expect(checkImagePath('').ok).toBe(true);
    expect(checkImagePath('', { required: true }).ok).toBe(false);
    for (const bad of ['/articles/a.webp', '../a.webp', 'a/b.svg', 'a b.webp', 'https://x.com/a.webp', 'a/b.txt']) {
      expect(checkImagePath(bad).ok).toBe(false);
    }
  });
});

describe('content-model: publish time', () => {
  it('converts India time to UTC and back', () => {
    const r = checkPublishTime('2026-12-01T10:30');
    expect(r.ok).toBe(true);
    expect(r.iso).toBe('2026-12-01T05:00:00.000Z');
    expect(toLocalInput('2026-12-01T05:00:00.000Z')).toBe('2026-12-01T10:30');
    expect(checkPublishTime('').iso).toBeNull();
    expect(checkPublishTime('tomorrow').ok).toBe(false);
  });
});
// END OF FILE
