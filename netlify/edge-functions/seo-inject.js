// @path: netlify/edge-functions/seo-inject.js
// Netlify Edge Function (Deno). Phase 9, decision P9-a.
// For /products/:slug, /category/:slug, /collections/:slug, /articles/:slug and /pages/:slug it reads ONE
// read-only database function (seo_page_data, public key) and puts real title, description, canonical,
// Open Graph and JSON-LD tags into the page <head>, so search engines and link previews see them
// without running JavaScript. If anything goes wrong the normal page is sent unchanged (never an error page).
// Needs these Netlify environment variables, available to Functions (see docs/LAUNCH_CHECKLIST.md):
//   SITE_URL, SUPABASE_URL, SUPABASE_ANON_KEY  (names VITE_SITE_URL, VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY also work)
//   SITE_NAME (optional, default "Smart Fashion")
import {
  buildProductSeo, buildListingSeo, buildArticleSeo, buildPageSeo, renderHeadTags,
} from '../../src/core/seo-tags.js';

const SEGMENT_TO_KIND = {
  products: 'product', category: 'category', collections: 'collection', articles: 'article', pages: 'page',
};
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const BUCKET = { product: 'product-images', category: 'content-images', collection: 'content-images', article: 'content-images' };

/** "/products/blue-shirt" -> { kind: 'product', slug: 'blue-shirt' }, anything else -> null. */
export function parsePath(pathname) {
  const parts = String(pathname || '').split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const kind = SEGMENT_TO_KIND[parts[0]];
  let slug;
  try { slug = decodeURIComponent(parts[1]); } catch { return null; }
  if (!kind || !SLUG_RE.test(slug) || slug.length > 200) return null;
  return { kind, slug };
}

/** Public address of a stored picture path. Returns '' when there is nothing usable. */
export function publicImageUrl(supabaseUrl, bucket, path) {
  if (!supabaseUrl || !bucket || !path || typeof path !== 'string') return '';
  if (path.includes('..')) return '';
  const encoded = path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return `${String(supabaseUrl).replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${encoded}`;
}

/** Turns the database answer into the SEO object. */
export function buildSeoFromData({ kind, data, siteUrl, brandName, supabaseUrl }) {
  if (!data) return null;
  const img = (path) => publicImageUrl(supabaseUrl, BUCKET[kind], path);
  if (kind === 'product') {
    const images = (data.images || []).map((i) => ({ url: img(i.path), alt: i.alt })).filter((i) => i.url);
    return buildProductSeo({ siteUrl, brandName, product: { ...data, images } });
  }
  if (kind === 'category' || kind === 'collection') {
    return buildListingSeo({ siteUrl, brandName, kind, item: { ...data, image_url: img(data.image_path) } });
  }
  if (kind === 'article') {
    return buildArticleSeo({ siteUrl, brandName, article: { ...data, cover_url: img(data.cover_image_path) } });
  }
  if (kind === 'page') return buildPageSeo({ siteUrl, brandName, page: data });
  return null;
}

// Tags the page already holds that the new block replaces. Matching is on whole tags only.
const REPLACED = [
  /<title\b[^>]*>[\s\S]*?<\/title>\s*/gi,
  /<meta\s+[^>]*name=["']description["'][^>]*>\s*/gi,
  /<meta\s+[^>]*name=["']robots["'][^>]*>\s*/gi,
  /<meta\s+[^>]*name=["']twitter:[^"']*["'][^>]*>\s*/gi,
  /<meta\s+[^>]*property=["']og:[^"']*["'][^>]*>\s*/gi,
  /<link\s+[^>]*rel=["']canonical["'][^>]*>\s*/gi,
];

/** Removes the old tags and adds the new block just before </head>. Returns the original when there is no </head>. */
export function injectHead(html, tagsHtml) {
  const text = String(html);
  const m = /<\/head\s*>/i.exec(text);
  if (!m) return text;
  let head = text.slice(0, m.index);
  for (const re of REPLACED) head = head.replace(re, '');
  return head + tagsHtml + '\n' + text.slice(m.index);
}

function env(name) {
  try {
    return (globalThis.Netlify?.env?.get(name) || globalThis.Netlify?.env?.get('VITE_' + name) || '').trim();
  } catch { return ''; }
}

async function fetchPageData({ supabaseUrl, anonKey, kind, slug }) {
  const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/seo_page_data`, {
    method: 'POST',
    headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_kind: kind, p_slug: slug }),
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) return null;
  return res.json();
}

export default async function handler(request, context) {
  const response = await context.next();
  try {
    if (request.method !== 'GET') return response;
    if (response.status !== 200) return response;
    if (!(response.headers.get('content-type') || '').includes('text/html')) return response;

    const target = parsePath(new URL(request.url).pathname);
    if (!target) return response;

    const siteUrl = env('SITE_URL');
    const supabaseUrl = env('SUPABASE_URL');
    const anonKey = env('SUPABASE_ANON_KEY');
    if (!siteUrl || !supabaseUrl || !anonKey) return response;

    const data = await fetchPageData({ supabaseUrl, anonKey, kind: target.kind, slug: target.slug });
    if (!data) {
      // Not published (or unknown): keep the normal page but ask search engines not to list it.
      const headers = new Headers(response.headers);
      headers.set('x-robots-tag', 'noindex');
      return new Response(response.body, { status: response.status, headers });
    }

    const seo = buildSeoFromData({
      kind: target.kind, data, siteUrl, brandName: env('SITE_NAME') || 'Smart Fashion', supabaseUrl,
    });
    if (!seo) return response;

    const html = injectHead(await response.text(), renderHeadTags(seo));
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    return new Response(html, { status: 200, headers });
  } catch {
    return response; // never break a page because of SEO
  }
}

export const config = {
  path: ['/products/*', '/category/*', '/collections/*', '/articles/*', '/pages/*'],
};
// END OF FILE
