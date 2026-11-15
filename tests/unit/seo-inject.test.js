// @path: tests/unit/seo-inject.test.js
import { describe, it, expect } from 'vitest';
import { parsePath, publicImageUrl, buildSeoFromData, injectHead } from '../../netlify/edge-functions/seo-inject.js';
import { buildSitemapXml } from '../../netlify/edge-functions/sitemap.js';

describe('parsePath', () => {
  it('reads the five page types', () => {
    expect(parsePath('/products/blue-shirt')).toEqual({ kind: 'product', slug: 'blue-shirt' });
    expect(parsePath('/category/denim')).toEqual({ kind: 'category', slug: 'denim' });
    expect(parsePath('/collections/new')).toEqual({ kind: 'collection', slug: 'new' });
    expect(parsePath('/articles/a1')).toEqual({ kind: 'article', slug: 'a1' });
    expect(parsePath('/pages/privacy')).toEqual({ kind: 'page', slug: 'privacy' });
  });
  it('rejects lists, extra parts and bad slugs', () => {
    for (const p of ['/articles', '/products/a/b', '/shop', '/products/Bad_Slug', '/products/%E0%A4%A', '/products/', '/x/y'])
      expect(parsePath(p)).toBe(null);
  });
});

describe('publicImageUrl', () => {
  it('builds a storage address and encodes each part', () => {
    expect(publicImageUrl('https://a.supabase.co/', 'product-images', 'p1/a b.webp'))
      .toBe('https://a.supabase.co/storage/v1/object/public/product-images/p1/a%20b.webp');
  });
  it('returns empty for missing or unsafe input', () => {
    expect(publicImageUrl('https://a.supabase.co', 'b', '')).toBe('');
    expect(publicImageUrl('https://a.supabase.co', 'b', '../x')).toBe('');
    expect(publicImageUrl('', 'b', 'x')).toBe('');
  });
});

describe('buildSeoFromData', () => {
  const base = { siteUrl: 'https://shop.test', brandName: 'Smart Fashion', supabaseUrl: 'https://a.supabase.co' };
  it('product: price, stock and images come from the database answer', () => {
    const seo = buildSeoFromData({ ...base, kind: 'product', data: {
      slug: 'tee', name: 'Tee', description_md: 'Soft **cotton**', price_minor: 99900, in_stock: true,
      images: [{ path: 'p/960.webp', alt: 'Front' }],
    } });
    expect(seo.canonical).toBe('https://shop.test/products/tee');
    const product = seo.jsonLd.find((j) => j['@type'] === 'Product');
    expect(product.offers.price).toBe('999.00');
    expect(product.offers.availability).toMatch(/InStock/);
    expect(seo.og.image).toBe('https://a.supabase.co/storage/v1/object/public/product-images/p/960.webp');
  });
  it('returns null for no data, and handles each other kind', () => {
    expect(buildSeoFromData({ ...base, kind: 'product', data: null })).toBe(null);
    expect(buildSeoFromData({ ...base, kind: 'category', data: { slug: 'c', name: 'C' } }).canonical).toBe('https://shop.test/category/c');
    expect(buildSeoFromData({ ...base, kind: 'article', data: { slug: 'a', title: 'A', cover_image_path: 'x.webp' } }).og.type).toBe('article');
    expect(buildSeoFromData({ ...base, kind: 'page', data: { slug: 'p', title: 'P' } }).canonical).toBe('https://shop.test/pages/p');
  });
});

describe('injectHead', () => {
  const page = '<html><head><meta charset="utf-8"><title>Old</title>\n<meta name="description" content="old">\n<link rel="canonical" href="x">\n<meta property="og:title" content="old"><meta name="viewport" content="w"></head><body><title>keep</title></body></html>';
  it('replaces the old tags, keeps the rest, and inserts before </head>', () => {
    const out = injectHead(page, '<title>New</title>');
    expect(out.includes('<title>Old</title>')).toBe(false);
    expect(out.includes('content="old"')).toBe(false);
    expect(out.includes('<meta charset="utf-8">')).toBe(true);
    expect(out.includes('name="viewport"')).toBe(true);
    expect(out.includes('<title>New</title>\n</head>')).toBe(true);
    expect(out.includes('<body><title>keep</title>')).toBe(true);
  });
  it('returns the page unchanged when there is no </head>', () => {
    expect(injectHead('<p>x</p>', '<title>N</title>')).toBe('<p>x</p>');
  });
});

describe('buildSitemapXml', () => {
  it('lists static and database paths once, escaped, with dates', () => {
    const xml = buildSitemapXml('https://shop.test/', [
      { path: '/products/a&b', lastmod: '2026-11-01T00:00:00Z' },
      { path: '/products/a&b', lastmod: null },
      { path: '//evil.test', lastmod: null },
      { path: 'nopath', lastmod: null },
    ]);
    expect(xml.includes('<loc>https://shop.test/</loc>')).toBe(true);
    expect(xml.includes('<loc>https://shop.test/products/a&amp;b</loc><lastmod>2026-11-01T00:00:00.000Z</lastmod>')).toBe(true);
    expect(xml.split('products/a&amp;b').length - 1).toBe(1);
    expect(xml.includes('evil')).toBe(false);
    expect(xml.includes('nopath')).toBe(false);
  });
});
// END OF FILE
