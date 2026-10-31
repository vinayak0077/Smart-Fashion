// Vite multi-page configuration (decision D01).
//  - Every *.html file (storefront + /admin) is built automatically.
//  - Clean URLs from routes.config.js work in `npm run dev` AND `npm run preview`.
//  - `npm run build` also writes dist/_redirects and dist/_headers.
//  - %SITE_URL% and %THEME_COLOR% in HTML are filled in at build time.
import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { matchRoute, ADMIN_DIRECTORY } from './routes.config.js';
import { findHtmlInputs } from './scripts/html-inputs.mjs';
import { buildRedirects, buildHeaders, parseSupabaseOrigin } from './scripts/hosting.mjs';
import { parseTokens, resolveToken } from './scripts/tokens-parser.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));

/** URLs that belong to Vite itself or to real files: never rewrite these. */
function isInternalPath(pathname) {
  return (
    pathname.startsWith('/@') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/') ||
    pathname.startsWith('/__') ||
    /\.[a-z0-9]+$/i.test(pathname) // has a file extension, e.g. /fonts/x.woff2, /admin/login.html
  );
}

/**
 * Connect-style middleware that applies routes.config.js rewrites.
 * `send404` sends the real 404 page WITH a 404 status, like the hosting platform does.
 */
function createCleanUrlMiddleware(send404) {
  return function cleanUrlMiddleware(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const [pathname, search = ''] = (req.url || '/').split('?');
    const query = search ? `?${search}` : '';

    if (pathname === ADMIN_DIRECTORY) {
      req.url = `${ADMIN_DIRECTORY}/index.html${query}`;
      return next();
    }
    if (isInternalPath(pathname) || pathname === '/' || pathname === `${ADMIN_DIRECTORY}/`)
      return next();

    const hit = matchRoute(pathname);
    if (hit && hit.route.status !== 404) {
      req.url = hit.route.template + query;
      return next();
    }
    // The 404 route itself, or a path that is not a known route.
    return send404(req, res, next);
  };
}

function sendHtml(res, status, html) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(html);
}

function smartFashionPlugin(env) {
  const tokens = parseTokens(readFileSync(resolve(root, 'src/styles/tokens.css'), 'utf8'));
  const themeColor = resolveToken('--color-bg', tokens);
  const siteUrl = (env.VITE_SITE_URL || '').trim().replace(/\/+$/, '');
  const siteUrlMissing = !siteUrl || /YOUR_/i.test(siteUrl);

  return {
    name: 'smart-fashion-hosting',
    transformIndexHtml(html, ctx) {
      // Dev falls back to the dev server address; a production build uses a visible placeholder.
      const fallback = ctx.server ? 'http://localhost:5173' : 'https://YOUR_WEBSITE_URL';
      return html
        .replaceAll('%SITE_URL%', siteUrlMissing ? fallback : siteUrl)
        .replaceAll('%THEME_COLOR%', themeColor);
    },
    configureServer(server) {
      server.middlewares.use(
        createCleanUrlMiddleware(async (req, res, next) => {
          try {
            const raw = readFileSync(resolve(root, '404.html'), 'utf8');
            sendHtml(res, 404, await server.transformIndexHtml('/404.html', raw));
          } catch (error) {
            next(error);
          }
        })
      );
    },
    configurePreviewServer(server) {
      const outDir = resolve(root, server.config.build.outDir);
      server.middlewares.use(
        createCleanUrlMiddleware((req, res, next) => {
          try {
            sendHtml(res, 404, readFileSync(resolve(outDir, '404.html'), 'utf8'));
          } catch {
            next(); // nothing built yet: let the preview server answer
          }
        })
      );
    },
    generateBundle() {
      if (siteUrlMissing) {
        this.warn(
          'VITE_SITE_URL is missing or a placeholder: canonical/Open Graph URLs use a placeholder.'
        );
      }
      const { text, warnings } = buildHeaders({
        supabaseOrigin: parseSupabaseOrigin(env.VITE_SUPABASE_URL),
      });
      warnings.forEach((w) => this.warn(w));
      this.emitFile({ type: 'asset', fileName: '_redirects', source: buildRedirects() });
      this.emitFile({ type: 'asset', fileName: '_headers', source: text });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, 'VITE_');
  return {
    root,
    appType: 'mpa',
    plugins: [smartFashionPlugin(env)],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: { input: findHtmlInputs(root) },
    },
    server: { port: 5173 },
    preview: { port: 4173 },
    test: {
      include: ['tests/unit/**/*.test.js', 'tests/contract/**/*.test.js'],
      environment: 'node',
    },
  };
});
