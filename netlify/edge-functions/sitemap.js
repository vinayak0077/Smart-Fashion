// @path: netlify/edge-functions/sitemap.js
// Netlify Edge Function (Deno). Phase 9, decision P9-b. Serves /sitemap.xml from the read-only
// database function seo_sitemap_urls() (published rows only) plus the fixed public pages.
// Same environment variables as seo-inject.js. On any problem it answers 503 (search engines retry later).
const STATIC_PATHS = ['/', '/shop', '/new-arrivals', '/sale', '/trending', '/featured', '/articles', '/contact'];

const xmlEscape = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** rows: [{ path, lastmod }]. Returns the sitemap XML text. Paths that do not start with "/" are skipped. */
export function buildSitemapXml(siteUrl, rows) {
  const base = String(siteUrl || '').replace(/\/+$/, '');
  const seen = new Set();
  const entries = [];
  const add = (path, lastmod) => {
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || seen.has(path)) return;
    seen.add(path);
    let line = `  <url><loc>${xmlEscape(base + path)}</loc>`;
    const d = lastmod ? new Date(lastmod) : null;
    if (d && !Number.isNaN(d.getTime())) line += `<lastmod>${d.toISOString()}</lastmod>`;
    entries.push(line + '</url>');
  };
  STATIC_PATHS.forEach((p) => add(p, null));
  (Array.isArray(rows) ? rows : []).forEach((r) => add(r && r.path, r && r.lastmod));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
}

function env(name) {
  try {
    return (globalThis.Netlify?.env?.get(name) || globalThis.Netlify?.env?.get('VITE_' + name) || '').trim();
  } catch { return ''; }
}

export default async function handler() {
  const siteUrl = env('SITE_URL');
  const supabaseUrl = env('SUPABASE_URL');
  const anonKey = env('SUPABASE_ANON_KEY');
  const fail = () => new Response('Sitemap unavailable', { status: 503, headers: { 'retry-after': '3600' } });
  if (!siteUrl || !supabaseUrl || !anonKey) return fail();
  try {
    const res = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/seo_sitemap_urls`, {
      method: 'POST',
      headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return fail();
    const xml = buildSitemapXml(siteUrl, await res.json());
    return new Response(xml, {
      status: 200,
      headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=900' },
    });
  } catch {
    return fail();
  }
}

export const config = { path: '/sitemap.xml' };
// END OF FILE
