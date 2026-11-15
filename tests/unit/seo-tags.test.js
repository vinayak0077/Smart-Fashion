// @path: tests/unit/seo-tags.test.js
import { describe, it, expect } from 'vitest';
import {
  escapeHtml, safeJsonLd, truncate, stripMarkdown, absoluteUrl, minorToDecimal,
  buildProductSeo, buildListingSeo, buildArticleSeo, buildPageSeo,
  buildBreadcrumbJsonLd, buildOrganizationJsonLd, renderHeadTags, TITLE_MAX, DESCRIPTION_MAX,
} from '../../src/core/seo-tags.js';

const SITE = 'https://shop.example.com/';

describe('helpers', () => {
  it('escapes HTML characters', () => {
    expect(escapeHtml('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
    expect(escapeHtml(null)).toBe('');
  });
  it('makes JSON-LD safe against closing the script tag', () => {
    const out = safeJsonLd({ a: '</script><script>alert(1)</script>' });
    expect(out).not.toContain('<');
    expect(JSON.parse(out).a).toBe('</script><script>alert(1)</script>');
  });
  it('truncates at a word edge', () => {
    const t = truncate('word '.repeat(60), 40);
    expect(t.length).toBeLessThanOrEqual(40);
    expect(t.endsWith('...')).toBe(true);
    expect(truncate('short', 40)).toBe('short');
  });
  it('strips Markdown', () => {
    expect(stripMarkdown('# Hi\n**bold** [link](http://x.y) ![img](a.png)')).toBe('Hi bold link');
  });
  it('builds absolute URLs and refuses unsafe ones', () => {
    expect(absoluteUrl(SITE, '/a')).toBe('https://shop.example.com/a');
    expect(absoluteUrl(SITE, 'https://cdn.x/y.jpg')).toBe('https://cdn.x/y.jpg');
    expect(absoluteUrl(SITE, 'javascript:alert(1)')).toBe('');
    expect(absoluteUrl(SITE, '//evil.com/x')).toBe('');
    expect(absoluteUrl('', '/a')).toBe('');
  });
  it('turns paise into a decimal string', () => {
    expect(minorToDecimal(129900)).toBe('1299.00');
    expect(minorToDecimal(5)).toBe('0.05');
    expect(minorToDecimal(1.5)).toBeNull();
    expect(minorToDecimal(-1)).toBeNull();
  });
});

describe('product', () => {
  const product = {
    name: 'Blue Slim Jeans', slug: 'blue-slim-jeans', description_md: 'Soft **denim**.',
    price_minor: 149900, in_stock: true, sku: 'BJ-1', rating_avg: 4.46, rating_count: 12,
    category_name: 'Jeans', category_slug: 'jeans',
    images: [{ url: '/img/a.webp', alt: 'Front' }],
  };
  it('creates canonical, price and availability', () => {
    const seo = buildProductSeo({ siteUrl: SITE, brandName: 'Smart Fashion', product });
    expect(seo.canonical).toBe('https://shop.example.com/products/blue-slim-jeans');
    const ld = seo.jsonLd[0];
    expect(ld['@type']).toBe('Product');
    expect(ld.offers.price).toBe('1499.00');
    expect(ld.offers.priceCurrency).toBe('INR');
    expect(ld.offers.availability).toBe('https://schema.org/InStock');
    expect(ld.aggregateRating.ratingValue).toBe(4.5);
    expect(seo.jsonLd[1]['@type']).toBe('BreadcrumbList');
    expect(seo.jsonLd[1].itemListElement).toHaveLength(3);
  });
  it('marks out of stock and omits rating when there are no reviews', () => {
    const seo = buildProductSeo({ siteUrl: SITE, brandName: 'SF', product: { ...product, in_stock: false, rating_count: 0 } });
    expect(seo.jsonLd[0].offers.availability).toBe('https://schema.org/OutOfStock');
    expect(seo.jsonLd[0].aggregateRating).toBeUndefined();
  });
  it('leaves offers out when the price is unknown', () => {
    const seo = buildProductSeo({ siteUrl: SITE, brandName: 'SF', product: { ...product, price_minor: null } });
    expect(seo.jsonLd[0].offers).toBeUndefined();
  });
  it('keeps title and description within limits', () => {
    const seo = buildProductSeo({ siteUrl: SITE, brandName: 'SF', product: { ...product, name: 'x '.repeat(80), description_md: 'y '.repeat(300) } });
    expect(seo.title.length).toBeLessThanOrEqual(TITLE_MAX + 20);
    expect(seo.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });
});

describe('other pages', () => {
  it('category and collection', () => {
    const c = buildListingSeo({ siteUrl: SITE, brandName: 'SF', kind: 'category', item: { name: 'Shirts', slug: 'shirts' } });
    expect(c.canonical).toBe('https://shop.example.com/category/shirts');
    const k = buildListingSeo({ siteUrl: SITE, brandName: 'SF', kind: 'collection', item: { name: 'Sale', slug: 'sale', description: 'Offers' } });
    expect(k.canonical).toBe('https://shop.example.com/collections/sale');
    expect(k.description).toBe('Offers');
  });
  it('article has dates and Article type', () => {
    const a = buildArticleSeo({ siteUrl: SITE, brandName: 'SF', article: { title: 'Denim guide', slug: 'denim', summary: 'S', published_at: '2026-01-02T00:00:00Z' } });
    expect(a.og.type).toBe('article');
    expect(a.jsonLd[0].datePublished).toBe('2026-01-02T00:00:00Z');
    expect(a.jsonLd[0].dateModified).toBe('2026-01-02T00:00:00Z');
  });
  it('content page', () => {
    const p = buildPageSeo({ siteUrl: SITE, brandName: 'SF', page: { title: 'About us', slug: 'about-us', body_md: '# About\nWe make shirts.' } });
    expect(p.canonical).toBe('https://shop.example.com/pages/about-us');
    expect(p.description).toBe('About We make shirts.');
  });
  it('organization and breadcrumbs', () => {
    expect(buildOrganizationJsonLd({ siteUrl: SITE, name: '' })).toBeNull();
    const o = buildOrganizationJsonLd({ siteUrl: SITE, name: 'SF', logoUrl: '/logo.svg', sameAs: ['https://x.com/a', 'javascript:1'] });
    expect(o.logo).toBe('https://shop.example.com/logo.svg');
    expect(o.sameAs).toEqual(['https://x.com/a']);
    expect(buildBreadcrumbJsonLd(SITE, [])).toBeNull();
  });
});

describe('renderHeadTags', () => {
  it('escapes every value and never lets text break out', () => {
    const seo = buildProductSeo({
      siteUrl: SITE, brandName: 'SF',
      product: { name: 'A"><script>alert(1)</script>', slug: 's', price_minor: 100, in_stock: true, images: [] },
    });
    const html = renderHeadTags(seo);
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<link rel="canonical" href="https://shop.example.com/products/s">');
    expect(html).toContain('application/ld+json');
  });
  it('adds noindex only when asked and handles empty input', () => {
    expect(renderHeadTags({})).toContain('twitter:card');
    expect(renderHeadTags({ robots: 'noindex, nofollow' })).toContain('noindex');
  });
});
// END OF FILE
