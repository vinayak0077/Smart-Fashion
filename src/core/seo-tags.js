// @path: src/core/seo-tags.js
// Builds page tags for search engines and link previews (PART 3.8, Phase 9).
// Pure functions: no network, no page access. Safe to use in a Netlify Edge Function.
// Every value that ends up in HTML is escaped here. JSON-LD is made safe against "</script>".

const AVAILABLE = 'https://schema.org/InStock';
const UNAVAILABLE = 'https://schema.org/OutOfStock';

export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 160;

/** Escape text for use inside HTML text or a double-quoted attribute. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** JSON for a <script type="application/ld+json"> block, safe against closing the tag early. */
export function safeJsonLd(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Cut text at a word edge and add "..." when it was longer than max. */
export function truncate(text, max) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 3);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return base.replace(/[\s,.;:!-]+$/, '') + '...';
}

/** Plain text from Markdown (descriptions only; the result is escaped later). */
export function stripMarkdown(md) {
  return String(md ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>~]/g, '')
    .replace(/^\s*[-+]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Full address from the site address and a path or an address. Only http(s) is returned. */
export function absoluteUrl(siteUrl, pathOrUrl) {
  const base = String(siteUrl ?? '').replace(/\/+$/, '');
  const value = String(pathOrUrl ?? '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('//')) return '';
  if (!base) return '';
  return base + (value.startsWith('/') ? value : '/' + value);
}

/** Paise (integer) to "1299.00" for structured data. Integers only. */
export function minorToDecimal(minor) {
  if (!Number.isSafeInteger(minor) || minor < 0) return null;
  const rupees = Math.floor(minor / 100);
  const paise = String(minor % 100).padStart(2, '0');
  return `${rupees}.${paise}`;
}

function withBrand(title, brandName) {
  const t = String(title ?? '').trim();
  const b = String(brandName ?? '').trim();
  if (!b || !t) return t || b;
  if (t.toLowerCase().includes(b.toLowerCase())) return t;
  const joined = `${t} | ${b}`;
  return joined.length <= TITLE_MAX ? joined : t;
}

function baseSeo({ siteUrl, brandName, title, description, path, image, imageAlt, type, noindex }) {
  const canonical = absoluteUrl(siteUrl, path);
  const img = absoluteUrl(siteUrl, image);
  const finalTitle = withBrand(truncate(title, TITLE_MAX), brandName);
  const finalDescription = truncate(description, DESCRIPTION_MAX);
  return {
    title: finalTitle,
    description: finalDescription,
    canonical,
    robots: noindex ? 'noindex, nofollow' : '',
    og: {
      type: type || 'website',
      title: finalTitle,
      description: finalDescription,
      url: canonical,
      image: img,
      imageAlt: imageAlt || '',
      siteName: brandName || '',
    },
    jsonLd: [],
  };
}

export function buildBreadcrumbJsonLd(siteUrl, crumbs) {
  const items = (crumbs || []).filter((c) => c && c.name && c.path !== null && c.path !== undefined);
  if (!items.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: String(c.name),
      item: absoluteUrl(siteUrl, c.path),
    })),
  };
}

export function buildOrganizationJsonLd({ siteUrl, name, logoUrl, sameAs }) {
  if (!name) return null;
  const data = { '@context': 'https://schema.org', '@type': 'Organization', name: String(name), url: absoluteUrl(siteUrl, '/') };
  const logo = absoluteUrl(siteUrl, logoUrl);
  if (logo) data.logo = logo;
  const links = (sameAs || []).map((u) => absoluteUrl('', u)).filter(Boolean);
  if (links.length) data.sameAs = links;
  return data;
}

/**
 * product: { name, slug, description_md, price_minor, in_stock, images:[{url,alt}], sku?, rating_avg?, rating_count?, category_name? }
 * The price must be the server's effective price (never typed by hand).
 */
export function buildProductSeo({ siteUrl, brandName, product }) {
  const p = product || {};
  const path = `/products/${p.slug}`;
  const first = Array.isArray(p.images) && p.images[0] ? p.images[0] : null;
  const description = stripMarkdown(p.description_md || p.short_description || '') || p.name;
  const seo = baseSeo({
    siteUrl, brandName, title: p.meta_title || p.name, description: p.meta_description || description,
    path, image: first && first.url, imageAlt: first && first.alt, type: 'product',
  });
  const price = minorToDecimal(p.price_minor);
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: String(p.name ?? ''),
    description: seo.description,
    url: seo.canonical,
  };
  const images = (p.images || []).map((i) => absoluteUrl(siteUrl, i && i.url)).filter(Boolean);
  if (images.length) ld.image = images;
  if (p.sku) ld.sku = String(p.sku);
  if (brandName) ld.brand = { '@type': 'Brand', name: String(brandName) };
  if (price !== null) {
    ld.offers = {
      '@type': 'Offer',
      priceCurrency: 'INR',
      price,
      availability: p.in_stock ? AVAILABLE : UNAVAILABLE,
      url: seo.canonical,
    };
  }
  if (Number(p.rating_count) > 0 && Number(p.rating_avg) > 0) {
    ld.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: Number(Number(p.rating_avg).toFixed(1)),
      reviewCount: Math.trunc(Number(p.rating_count)),
    };
  }
  seo.jsonLd.push(ld);
  const crumbs = [{ name: 'Home', path: '/' }];
  if (p.category_name) crumbs.push({ name: p.category_name, path: p.category_slug ? `/category/${p.category_slug}` : '/shop' });
  crumbs.push({ name: p.name, path });
  const bc = buildBreadcrumbJsonLd(siteUrl, crumbs);
  if (bc) seo.jsonLd.push(bc);
  return seo;
}

/** kind: 'category' | 'collection'. item: { name, slug, description?, image_url?, meta_title?, meta_description? } */
export function buildListingSeo({ siteUrl, brandName, kind, item }) {
  const i = item || {};
  const base = kind === 'collection' ? '/collections/' : '/category/';
  const path = base + i.slug;
  const seo = baseSeo({
    siteUrl, brandName, title: i.meta_title || i.name,
    description: i.meta_description || stripMarkdown(i.description || '') || `Shop ${i.name}`,
    path, image: i.image_url, imageAlt: i.name,
  });
  const bc = buildBreadcrumbJsonLd(siteUrl, [
    { name: 'Home', path: '/' },
    { name: kind === 'collection' ? 'Collections' : 'Shop', path: kind === 'collection' ? '/shop' : '/shop' },
    { name: i.name, path },
  ]);
  if (bc) seo.jsonLd.push(bc);
  return seo;
}

/** article: { title, slug, summary?, body_md?, cover_image_path/url?, cover_alt?, published_at, updated_at?, author? } */
export function buildArticleSeo({ siteUrl, brandName, article }) {
  const a = article || {};
  const path = `/articles/${a.slug}`;
  const image = a.cover_url || a.cover_image_url || '';
  const seo = baseSeo({
    siteUrl, brandName, title: a.seo_title || a.title,
    description: a.seo_description || a.summary || stripMarkdown(a.body_md || ''),
    path, image, imageAlt: a.cover_alt || a.title, type: 'article',
  });
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: truncate(a.title, 110),
    mainEntityOfPage: seo.canonical,
  };
  if (image) ld.image = [absoluteUrl(siteUrl, image)];
  if (a.published_at) ld.datePublished = a.published_at;
  if (a.updated_at || a.published_at) ld.dateModified = a.updated_at || a.published_at;
  if (brandName) ld.author = { '@type': 'Organization', name: String(brandName) };
  seo.jsonLd.push(ld);
  const bc = buildBreadcrumbJsonLd(siteUrl, [
    { name: 'Home', path: '/' },
    { name: 'Articles', path: '/articles' },
    { name: a.title, path },
  ]);
  if (bc) seo.jsonLd.push(bc);
  return seo;
}

/** page: { title, slug, body_md?, meta_title?, meta_description? } (content pages at /pages/<slug>) */
export function buildPageSeo({ siteUrl, brandName, page }) {
  const p = page || {};
  return baseSeo({
    siteUrl, brandName, title: p.meta_title || p.title,
    description: p.meta_description || stripMarkdown(p.body_md || '') || p.title,
    path: `/pages/${p.slug}`,
  });
}

/** The tags as one block of HTML for <head>. Every value is escaped. */
export function renderHeadTags(seo) {
  const s = seo || {};
  const out = [];
  if (s.title) out.push(`<title>${escapeHtml(s.title)}</title>`);
  if (s.description) out.push(`<meta name="description" content="${escapeHtml(s.description)}">`);
  if (s.canonical) out.push(`<link rel="canonical" href="${escapeHtml(s.canonical)}">`);
  if (s.robots) out.push(`<meta name="robots" content="${escapeHtml(s.robots)}">`);
  const og = s.og || {};
  const meta = (prop, val) => val && out.push(`<meta property="${prop}" content="${escapeHtml(val)}">`);
  meta('og:type', og.type);
  meta('og:title', og.title);
  meta('og:description', og.description);
  meta('og:url', og.url);
  meta('og:image', og.image);
  meta('og:image:alt', og.imageAlt);
  meta('og:site_name', og.siteName);
  out.push(`<meta name="twitter:card" content="${og.image ? 'summary_large_image' : 'summary'}">`);
  if (og.title) out.push(`<meta name="twitter:title" content="${escapeHtml(og.title)}">`);
  if (og.description) out.push(`<meta name="twitter:description" content="${escapeHtml(og.description)}">`);
  if (og.image) out.push(`<meta name="twitter:image" content="${escapeHtml(og.image)}">`);
  for (const block of s.jsonLd || []) {
    if (block) out.push(`<script type="application/ld+json">${safeJsonLd(block)}</script>`);
  }
  return out.join('\n');
}
// END OF FILE
