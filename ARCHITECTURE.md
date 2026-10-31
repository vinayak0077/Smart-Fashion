# ARCHITECTURE

How Smart Fashion is put together, in plain words. Written in Phase 0; updated at the end of every phase.
The brief (`projectsf_v2.txt`) is the authority. This file describes what has actually been built.

---

## 1. The big picture

Smart Fashion is a **multi-page website**: every kind of page (shop, product, cart, ...) is its own HTML file.
There is no UI framework. Code is plain JavaScript "modules". The data and the business rules live in
**Supabase** (a hosted Postgres database plus login, file storage, and small server functions).

```
 Visitor's browser                                     Supabase (server)
 ┌────────────────────────────────────────┐            ┌───────────────────────────┐
 │ HTML page  (shop.html, product.html...)│            │ Postgres database + RLS   │
 │      │                                 │            │ SQL functions (quote_cart,│
 │      ▼                                 │            │   create_order_tx, ...)   │
 │ pages/        one entry file per page  │            │ Auth (login, MFA)         │
 │      ▼                                 │            │ Storage (images)          │
 │ services/     what the site can DO     │  internet  │ Edge Functions (payments, │
 │      ▼                                 │ ─────────▶ │   emails, webhooks)       │
 │ repositories/ the "shape" of data calls│            └───────────────────────────┘
 │      ▼                                 │
 │ adapters/     the ONLY code that talks │            Razorpay (payments) is called
 │               to Supabase / Razorpay   │            only from Edge Functions.
 └────────────────────────────────────────┘
```

**The layering rule (enforced by ESLint):** `pages -> services -> repositories -> adapters -> server`.
A page never talks to Supabase directly. Only code inside `src/adapters/backend/` and `src/adapters/storage/` may import the Supabase SDK. If it is imported anywhere else, `npm run lint` fails.

**The money rule:** the browser only *shows* prices. Totals, discounts, tax and shipping are computed by one database function, `quote_cart` (Phase 1). No pricing rule is written in JavaScript.

---

## 2. Folder map (what exists today)

```
smart-fashion/
├─ index.html, shop.html, ... (20 files)   PLACEHOLDER pages. One per page type. Replaced phase by phase.
├─ admin/index.html                        PLACEHOLDER admin home. Real admin pages are added in Phases 7-8.
├─ routes.config.js                        THE list of clean URLs (see section 3)
├─ vite.config.js                          Build + dev-server settings and a small plugin
├─ netlify.toml                            Hosting build settings
├─ eslint.config.js, .prettierrc.json      Code-quality rules
├─ playwright.config.js                    Real-browser test settings
├─ .env.example                            The list of settings (placeholders only!)
├─ public/                                 Files served as-is: fonts/, favicon.svg, robots.txt, brand/
├─ scripts/
│   ├─ hosting.mjs                         Generates _redirects and _headers (incl. the CSP)
│   ├─ check-contrast.mjs                  npm run check:contrast
│   ├─ check-tokens.mjs                    npm run lint:tokens
│   ├─ tokens-parser.mjs, html-inputs.mjs  Small helpers for the above
├─ src/
│   ├─ config/        index.js (assertConfig, getConfig), features.js
│   ├─ core/          money, dom, router, events, errors, validate, format, storage, a11y
│   ├─ components/    setup-required.js (more in Phase 2)
│   ├─ pages/         placeholder.js (one real entry file per page from Phase 3)
│   ├─ services/      EMPTY until Phase 2
│   ├─ repositories/  EMPTY until Phase 2 (interfaces + contract tests)
│   ├─ adapters/      backend/supabase/, storage/, payments/, email/   EMPTY until Phase 1-2
│   └─ styles/        main.css, tokens.css, fonts.css, reset.css, base.css, layout.css,
│                     utilities.css, components/shell.css, pages/ admin/ (empty)
├─ supabase/          migrations/, functions/_shared/, seed/demo/   EMPTY until Phase 1
└─ tests/             unit/ (117 tests), e2e/ (written, not yet run), contract/ (empty)
```

Empty folders hold a `.gitkeep` file so git keeps them.

---

## 3. Clean URLs (decision D03)

`/products/blue-jeans` is not a file. It is served by `product.html`, and the page reads `blue-jeans` from the path.
`routes.config.js` is the **only** place that lists these. It feeds three things so they can never disagree:

| Consumer | What it does with `routes.config.js` |
|---|---|
| `vite.config.js` | In `npm run dev` and `npm run preview`, rewrites `/products/blue-jeans` to `/product.html` (query string kept). Unknown paths get the 404 page with a real 404 status. |
| `scripts/hosting.mjs` | At build time writes `dist/_redirects` for Netlify (`/products/:slug  /product.html  200`). |
| `src/core/router.js` | In the browser, `getPathParam('slug')` reads the value, `buildUrl('product', {slug})` builds links. |

**To add a page:** add one entry to `routes.config.js`, create the template `.html` file in the project root, then run `npm test` (a test fails if the template is missing).
Admin pages are real files under `/admin/` and need no entry.

All asset and script paths inside HTML start with `/` so they work from any URL depth.

---

## 4. Styling (PART 2 and 3.9)

* **`src/styles/tokens.css` is the only place that holds colors, fonts, sizes, spacing and shadows.** It is an exact copy of PART 2.3. To rebrand, edit the `PALETTE` block at the top and run `npm run check:contrast`.
* Everything else uses `var(--token)` names. `npm run lint:tokens` fails if a raw hex color, `rgb()`, color name, or pixel size (other than 0, 1px, 2px) appears anywhere else.
* **Cascade layers** make order predictable without fighting specificity. Order, weakest to strongest:
  `reset < tokens < base < layout < components < pages < utilities`.
* Every page links one stylesheet: `/src/styles/main.css`.
* Class prefixes: `l-` layout, `c-` component, `u-` utility. Component files live in `styles/components/`.
* Fonts are self-hosted (`public/fonts/`). Never use `--font-display` for prices (it has no rupee sign).

---

## 5. The shared page shell (PART 3.8)

Every HTML page has the same skeleton: language, viewport, unique title and description, canonical URL, social-media (Open Graph, Twitter) tags, theme color, favicon, preloaded fonts, a **Skip to content** link, header / `<main id="main">` / footer areas, a polite screen-reader announcement region (`#sf-live-polite`), and a `<noscript>` message.
`<main>` has `tabindex="-1"` so script can move focus to it after navigation.
In placeholder pages `<body data-page data-phase data-label>` tell `placeholder.js` what to show.

`%SITE_URL%` and `%THEME_COLOR%` inside HTML are filled in by the Vite plugin at dev and build time.

---

## 6. Configuration and secrets (PART 3.1, 3.7)

* Settings live in `.env.local` (never committed). `.env.example` lists every name with placeholder values only.
* **Only names starting with `VITE_` reach the browser.** Real secrets (service-role key, Razorpay secret, webhook secret, email key) are server-only: set them as Supabase Edge Function secrets or in your hosting provider's secret manager.
* Only `src/config/index.js` reads environment variables. Everything else imports from it.
* `assertConfig()` returns a list of problems (variable **names** and reasons, never values). Pages show a **Setup required** screen instead of crashing. It also flags: any `VITE_*SECRET*` or `VITE_*SERVICE_ROLE*` variable, and a Supabase secret key pasted into the public key variable.

---

## 7. Security baseline in place after Phase 0

| Protection | Where | Proven by |
|---|---|---|
| No raw HTML injection | `h()` always treats text as text; `setSafeHTML()` uses a strict DOMPurify allowlist (no scripts, handlers, `data:` URLs, style, forms) | `tests/unit/dom.test.js`; ESLint bans `innerHTML` etc. |
| Safe links | `h()` drops `javascript:`, `data:` and protocol-relative `//` URLs | `dom.test.js` |
| Open-redirect protection | `safeNextPath()` accepts only same-site paths for `?next=` | `router.test.js` |
| Content-Security-Policy + headers | Generated `dist/_headers`; stricter policy for `/admin/*` | `hosting.test.js` (header text); NOT yet tested on a live server |
| Secrets kept out of git and out of the browser | `.gitignore`, `.env.example` rules, `assertConfig()` | `env-example.test.js`, `config.test.js` |
| Supabase SDK confined to adapters | ESLint `no-restricted-imports` | `lint-rules.test.js` |
| Errors never leak internals | `normalizeError()` returns generic text for unknown errors | `errors.test.js` |

Still to come: row-level security, rate limits, webhook verification, MFA (Phase 1 onward).

---

## 8. Build and hosting

* `npm run dev` : development server with clean URLs.
* `npm run build` : builds every `*.html` file (found automatically, including `/admin`) into `dist/` and writes `dist/_redirects` and `dist/_headers`. It prints a warning if `VITE_SITE_URL` or `VITE_SUPABASE_URL` are missing, because the canonical URLs and the CSP would then contain placeholders.
* `npm run preview` : serves the built `dist/` with the same clean URLs.
* Hosting: Netlify (`netlify.toml`), publishing `dist/`.

---

## 9. Testing and quality commands

| Command | What it checks |
|---|---|
| `npm test` | 117 unit tests (Vitest) |
| `npm run lint` | ESLint (including the Supabase-import and innerHTML rules) and the token lint |
| `npm run format:check` | Prettier formatting (`npm run format` fixes it) |
| `npm run check:contrast` | WCAG contrast of the palette (9 required pairs) |
| `npm run test:e2e` | Real-browser tests (written; first run: `npx playwright install chromium`) |

---

## 10. Phase-by-phase growth

| Phase | Adds |
|---|---|
| 1 | Database, security rules (RLS), SQL functions, Edge Functions, Supabase adapter |
| 2 | Services, repositories, navbar/footer/toast and other shared components, `bootstrap.js` |
| 3-6 | Real storefront pages, replacing placeholders |
| 7-8 | Admin pages and modules |
| 9 | Hardening, SEO injection, launch checks |

*(Update the "what exists today" parts of this file at the end of every phase.)*
