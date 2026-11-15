// @path: scripts/check-launch.mjs
// Launch gate (Phase 9, decision c). Run before the REAL launch build:  npm run check:launch
// It fails (exit 1) while development leftovers remain. It checks FILES and ENVIRONMENT only.
// It cannot see database rows (demo data, TEMPLATE page text): use the SQL check in LAUNCH_CHECKLIST.md.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BRAND_FILES = [
  'public/brand/hero-desktop.jpg',
  'public/brand/hero-tablet.jpg',
  'public/brand/hero-mobile.jpg',
  'public/brand/logo.svg',
  'public/brand/og-default.jpg',
  'public/favicon.svg',
  'public/apple-touch-icon.png',
];

// Pages search engines must be allowed to index (a leftover "noindex" hides them from Google).
export const INDEXABLE_PAGES = [
  'index.html', 'shop.html', 'category.html', 'collection.html', 'product.html',
  'articles.html', 'article.html', 'page.html', 'contact.html',
];

export const BLOCKED_IN_ROBOTS = [
  '/admin', '/account', '/checkout', '/cart', '/order-confirmation', '/track-order',
];

const isPlaceholderValue = (v) => !v || !String(v).trim() || /YOUR_|CHANGE_ME|example\.com/i.test(v);

/**
 * @param {{ exists:(p:string)=>boolean, read:(p:string)=>string, listHtml:()=>string[] }} io  paths use "/"
 * @param {Record<string,string|undefined>} env
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function checkLaunch(io, env = {}) {
  const errors = [];
  const warnings = [];

  // 1. Environment
  if (isPlaceholderValue(env.VITE_SITE_URL)) errors.push('VITE_SITE_URL is missing or a placeholder.');
  else if (!/^https:\/\//i.test(env.VITE_SITE_URL.trim())) errors.push('VITE_SITE_URL must start with https://.');
  if (isPlaceholderValue(env.VITE_SUPABASE_URL)) errors.push('VITE_SUPABASE_URL is missing or a placeholder.');

  // 2. Placeholder pages and the developer test page
  const htmlFiles = io.listHtml();
  for (const file of htmlFiles) {
    if (/src\/pages\/placeholder\.js/.test(io.read(file))) errors.push(`${file} is still a placeholder page.`);
  }
  if (io.exists('components-test.html')) errors.push('components-test.html (developer page) must be deleted before launch.');

  // 3. Brand files
  for (const f of BRAND_FILES) if (!io.exists(f)) errors.push(`Missing brand file: ${f}`);

  // 4. noindex left on public pages
  for (const f of INDEXABLE_PAGES) {
    if (io.exists(f) && /<meta[^>]+name=["']robots["'][^>]*noindex/i.test(io.read(f)))
      errors.push(`${f} still has "noindex" (Google would not list it).`);
  }

  // 5. robots.txt
  if (!io.exists('public/robots.txt')) errors.push('public/robots.txt is missing.');
  else {
    const robots = io.read('public/robots.txt');
    for (const p of BLOCKED_IN_ROBOTS) {
      if (!new RegExp(`^\\s*Disallow:\\s*${p}\\b`, 'im').test(robots)) errors.push(`robots.txt does not Disallow ${p}.`);
    }
    if (!/^\s*Sitemap:\s*https:\/\//im.test(robots)) warnings.push('robots.txt has no "Sitemap: https://..." line.');
  }

  // 6. Build output (only when dist/ exists)
  if (io.exists('dist/_headers') && /YOUR_PROJECT_REF/.test(io.read('dist/_headers')))
    errors.push('dist/_headers still contains YOUR_PROJECT_REF: set VITE_SUPABASE_URL and rebuild.');
  if (io.exists('dist/index.html') && /YOUR_WEBSITE_URL/.test(io.read('dist/index.html')))
    errors.push('dist/index.html still contains YOUR_WEBSITE_URL: set VITE_SITE_URL and rebuild.');
  if (!io.exists('dist/_headers')) warnings.push('dist/_headers not found: run "npm run build" and then this check again.');

  return { errors, warnings };
}

/** Very small .env reader (KEY=VALUE lines). */
export function parseEnv(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

function realIo(root) {
  const skip = new Set(['node_modules', 'dist', '.git', 'tests', 'supabase', 'netlify']);
  const walk = (dir, acc) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!skip.has(e.name)) walk(join(dir, e.name), acc); }
      else if (e.name.endsWith('.html')) acc.push(relative(root, join(dir, e.name)).split(sep).join('/'));
    }
    return acc;
  };
  return {
    exists: (p) => existsSync(join(root, p)),
    read: (p) => readFileSync(join(root, p), 'utf8'),
    listHtml: () => walk(root, []),
  };
}

function main() {
  const root = process.cwd();
  const io = realIo(root);
  const fileEnv = {};
  for (const f of ['.env', '.env.production', '.env.local']) if (io.exists(f)) Object.assign(fileEnv, parseEnv(io.read(f)));
  const { errors, warnings } = checkLaunch(io, { ...fileEnv, ...process.env });
  warnings.forEach((w) => console.warn('WARNING:', w));
  if (errors.length) {
    errors.forEach((e) => console.error('NOT READY:', e));
    console.error(`FAILED: ${errors.length} launch blocker(s). (Database rows are NOT checked here.)`);
    process.exit(1);
  }
  console.log('OK: no file or environment launch blockers. Now run the database check in docs/LAUNCH_CHECKLIST.md.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
// END OF FILE
