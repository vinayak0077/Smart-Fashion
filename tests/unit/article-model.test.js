// @path: tests/unit/article-model.test.js
import { describe, expect, it } from 'vitest';
import { emptyForm, formFromRow, readingMinutes, unsafeMarkdownReason, validateArticleForm } from '../../src/admin/lib/article-model.js';

const good = {
  kind: 'article',
  title: 'Spring style guide',
  slug: 'spring-style-guide',
  excerpt: 'Five easy outfits for spring.',
  body_md: '# Spring\n\nWear light layers and soft colours this season.',
  cover_image_path: 'articles/spring/cover-960.webp',
  cover_alt: 'A model in a linen shirt',
  label: 'NEW',
  featured_rank: '2',
  publish_at: '',
};

describe('article-model: validateArticleForm', () => {
  it('accepts a good article and cleans values', () => {
    const r = validateArticleForm(good);
    expect(r.ok).toBe(true);
    expect(r.value.slug).toBe('spring-style-guide');
    expect(r.value.publish_at).toBeNull();
    expect(r.value.featured_rank).toBe(2);
    expect(r.value.label).toBe('NEW');
  });

  it('refuses missing or bad fields', () => {
    const r = validateArticleForm({ ...good, title: '', slug: 'Bad Slug', excerpt: '', body_md: 'short' });
    expect(r.ok).toBe(false);
    expect(r.errors.title).toBeTruthy();
    expect(r.errors.slug).toBeTruthy();
    expect(r.errors.excerpt).toBeTruthy();
    expect(r.errors.body_md).toBeTruthy();
  });

  it('needs a picture description when there is a picture, and a stored picture path', () => {
    expect(validateArticleForm({ ...good, cover_alt: '' }).errors.cover_alt).toBeTruthy();
    expect(validateArticleForm({ ...good, cover_image_path: '', cover_alt: '' }).ok).toBe(true);
    expect(validateArticleForm({ ...good, cover_image_path: 'https://x.com/a.webp' }).errors.cover_image_path).toBeTruthy();
  });

  it('checks the label and rank', () => {
    expect(validateArticleForm({ ...good, label: 'HOT' }).errors.label).toBeTruthy();
    expect(validateArticleForm({ ...good, featured_rank: '-1' }).errors.featured_rank).toBeTruthy();
    expect(validateArticleForm({ ...good, label: '', featured_rank: '' }).value.featured_rank).toBeNull();
  });

  it('lets a page skip the article-only fields and keeps its kind', () => {
    const r = validateArticleForm({ ...good, kind: 'page', page_kind: 'policy', excerpt: '', cover_image_path: '', cover_alt: '' });
    expect(r.ok).toBe(true);
    expect(r.value.page_kind).toBe('policy');
    expect(r.value.excerpt).toBeUndefined();
  });

  it('turns an India time into UTC', () => {
    expect(validateArticleForm({ ...good, publish_at: '2026-12-01T10:30' }).value.publish_at).toBe('2026-12-01T05:00:00.000Z');
  });
});

describe('article-model: safety and helpers', () => {
  it('refuses HTML and unsafe links in the body', () => {
    expect(unsafeMarkdownReason('Hello <script>alert(1)</script>')).toBeTruthy();
    expect(unsafeMarkdownReason('<img src=x onerror="alert(1)">')).toBeTruthy();
    expect(unsafeMarkdownReason('[click](javascript:alert(1))')).toBeTruthy();
    expect(unsafeMarkdownReason('A **bold** [link](/shop) and [site](https://example.com).')).toBeNull();
    expect(validateArticleForm({ ...good, body_md: 'Text <iframe src="x"></iframe> more text here' }).errors.body_md).toBeTruthy();
  });

  it('counts reading time and builds forms', () => {
    expect(readingMinutes('')).toBe(0);
    expect(readingMinutes('word '.repeat(400))).toBe(2);
    expect(emptyForm('page').kind).toBe('page');
    expect(formFromRow({ title: 'A', slug: 'a', publish_at: '2026-12-01T05:00:00.000Z', featured_rank: 3 }).publish_at).toBe('2026-12-01T10:30');
    expect(formFromRow({ kind: 'policy', title: 'A' }, 'page').page_kind).toBe('policy');
    expect(formFromRow(null).title).toBe('');
  });
});
// END OF FILE
