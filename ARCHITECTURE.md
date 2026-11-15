<!-- @path: ARCHITECTURE.md -->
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
│   ├─ check-rls-coverage.mjs              node scripts/check-rls-coverage.mjs (Phase 1: every table has RLS)
│   ├─ tokens-parser.mjs, html-inputs.mjs  Small helpers for the above
├─ src/
│   ├─ config/        index.js (assertConfig, getConfig), features.js
│   ├─ core/          money, dom, router, events, errors, validate, format, storage, a11y
│   ├─ components/    setup-required.js, navbar, footer, drawer, modal, toast, icons, breadcrumbs, price, product-card, gallery, size/color selectors, quantity-stepper, pagination, states, form-field (Phase 2)
│   ├─ pages/         placeholder.js (one real entry file per page from Phase 3)
│   ├─ services/      EMPTY until Phase 2
│   ├─ repositories/  EMPTY until Phase 2 (interfaces + contract tests)
│   ├─ adapters/      backend/supabase/, storage/, payments/, email/   EMPTY until Phase 1-2
│   └─ styles/        main.css, tokens.css, fonts.css, reset.css, base.css, layout.css,
│                     utilities.css, components/shell.css, pages/ admin/ (empty)
├─ supabase/          migrations/ (19 SQL files: 16 from steps 1-2, 3 from step 3A), tests/manual/ (1 smoke script), functions/_shared/, seed/demo/ (EMPTY until Phase 1 step 5)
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

Added in Phase 1 steps 1-2 (written, NOT yet run against a database): row-level security on every table, least-privilege grants, storage bucket policies; see section 11.
Added in Phase 1 step 3A (written, NOT yet run by me): server-only stock functions, a coupon-guessing limit; see section 12.
Still to come: webhook verification, MFA enrolment screens (Phase 1 step 3B onward).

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
| `node scripts/check-rls-coverage.mjs` | Static check of the database security rules (no database needed). Does NOT prove behaviour. |

---

## 10. Phase-by-phase growth

| Phase | Adds |
|---|---|
| 1 | Database (steps 1-2 applied to dev), SQL functions (3A and 3B run on dev), Edge Functions (written), demo seed and DB tests (steps 5-6 done and passed on dev) |
| 2 | Services, repositories, navbar/footer/toast and other shared components, `bootstrap.js` |
| 3 | Storefront browsing pages written (home, listing pages, product, articles, 404); see section 17 |
| 4-6 | Remaining real pages (auth, cart, checkout, account, content), replacing placeholders |
| 7-8 | Admin pages and modules |
| 9 | Hardening, SEO injection, launch checks |

*(Update the "what exists today" parts of this file at the end of every phase.)*


---

## 11. Database and security rules (Phase 1, steps 1-2)

**Status:** 16 migration files are written in `supabase/migrations/` (run in filename order). They have NOT yet been run
against a Postgres database (none was available to me). Run them with `supabase db reset` (see PROGRESS.md).

| File (prefix `20261031…`) | Contents |
|---|---|
| `000100_foundation` | `private` schema; `set_updated_at`, `bump_version` (D35), append-only guard, trigger-attach helpers |
| `000200_platform` | roles, permissions, role_permissions, staff_members, settings_public/private, rate_limits, audit_log; the 6 roles + permission matrix (reference data) |
| `000300_catalog` | tax_classes, size_guides, categories (max 2 levels by trigger), collections, products, product_categories, collection_products, product_colors, product_images, product_variants, related_products, faqs |
| `000400_customers` | profiles (no role column), addresses, wishlists(+items), carts(+items), account_deletion_requests |
| `000500_commerce_config` | coupons, shipping_zones, shipping_rates, serviceable_pincodes |
| `000600_orders_payments` | orders, order_items, order_events (append-only), order_status_transitions (+PART 3.3 rows), coupon_redemptions, payments, payment_events (UNIQUE provider+event id) |
| `000700_returns_refunds` | return_requests, return_items, refunds |
| `000800_inventory` | inventory, inventory_movements (append-only, restock-once index), stock_reservations |
| `000900_support_reviews_messaging` | support_requests, support_messages (is_internal), reviews, email_outbox, notifications |
| `001000_content` | articles, homepage_sections, banners, announcement_bars, navigation_menus/items, content_pages |
| `001100_rls_helpers` | `has_permission()`, `is_staff()`, ENABLE RLS on all 56 tables |
| `001200`-`001400_rls_*` | the policies (106 table policies) |
| `001500_storage` | 5 buckets with type/size limits and 18 storage policies |
| `001600_grants` | least-privilege grants, column limits, UPDATE/DELETE/TRUNCATE revoked on the 3 append-only tables |

**Two locks on every table.** (1) A GRANT says which operations a role may try at all. (2) An RLS policy says which rows.
The browser roles start with nothing; only what the policies use is granted. New tables get no browser access by default.

**Who can do what (summary).**
* Visitors: read published/active catalog, content, approved reviews, public settings. Nothing else.
* Customers: read and change only rows whose owner column is their own `auth.uid()` (profile, addresses, wishlist, cart,
  deletion request); read-only on their own orders, items, customer-visible order events, returns, support tickets
  (internal notes hidden), reviews. They cannot write orders, payments, refunds, returns, stock, reviews or tickets directly.
* Staff: `has_permission('x')` per the matrix in `000200_platform`; requires a verified second factor (`aal2`).
  Staff content/catalog edits are direct table writes guarded by RLS; orders, stock, refunds, returns go through functions (step 3).
* Server only (no browser grant, no policy): `settings_private`, `rate_limits`, `email_outbox`.

**Where the numbers come from (unchanged rule).** No pricing rule exists in SQL tables as logic. `orders` has a CHECK that
`total = subtotal - discount + shipping + cod`; `quote_cart` (step 3) will produce the values.

**What is deliberately not here yet:** all SQL functions except the security helpers, triggers for audit/rating cache, the
new-user profile trigger, the expiry job, Edge Functions, demo seed, database tests (Phase 1 steps 3-6).


---

## 12. Pricing and stock functions (Phase 1, step 3 part A)

**Status:** 3 migration files + 1 manual check script are written. I could NOT run them (no database in my workspace). You run them
in the Supabase SQL Editor and then run the smoke check (see PROGRESS.md).

| File | Contents |
|---|---|
| `migrations/20261031001700_rate_limit_helper` | `private.caller_key()`, `private.check_rate_limit()`: counts hits in `rate_limits` (hashed key, time window) |
| `migrations/20261031001800_stock_functions` | `reserve_stock`, `release_stock`, `convert_stock` (service_role only) |
| `migrations/20261031001900_quote_cart` | `quote_cart`: the one place prices, coupon, shipping, COD charge and tax are calculated |
| `tests/manual/part_a_smoke_check.sql` | 29 checks; creates labelled test rows, reports, then rolls everything back on purpose |

**How a quote is built (D09 order):** (1) each variant's price: override price if set, else sale price inside its window, else base
price; (2) one coupon, discount shared across eligible lines in whole paise, leftover paise to the largest line; (3) tax extracted from
what is paid per line (prices include tax); (4) shipping from the PIN code (free above the rate's threshold, measured after the coupon);
(5) COD charge. `total = subtotal - discount + shipping + COD`, the same rule the `orders` table enforces with a CHECK.

**Who may call what.** `quote_cart`: visitors, signed-in users and server code (it never accepts prices; signed-in callers cannot ask
about another customer). Stock functions: server code only. A customer can never change stock.

**Stock flow (D10).** `reserve_stock` (order created) -> `convert_stock` (order confirmed: stock becomes sold, ledger row written) or
`release_stock` (cancelled / failed / expired). All three are safe to repeat. Rows are locked in a fixed order so two shoppers cannot
oversell or deadlock.

**Still to come (step 3B):** `create_order_tx`, `transition_order`, expiry job and lazy release (these will call `release_stock`),
order/invoice/ticket number sequences, review check, rating cache, audit triggers, profile-on-signup trigger.


---

## 13. Orders, numbers, triggers and expiry (Phase 1, step 3 part B)

**Status:** 7 migration files + 1 manual check script are written. I ran them on a real PostgreSQL 16 in my workspace (with stand-ins for
Supabase's `auth` schema and for three files I did not have), where all 64 checks of the smoke check passed. I could NOT run them on Supabase
itself (pg_cron, the sign-up trigger on `auth.users` and the grants are unproven there). You run them and the check (see PROGRESS.md).

| File | Contents |
|---|---|
| `migrations/20261031002000_number_sequences` | order numbers `SF-100001`, ticket numbers `TK-100001` (sequences, set as column defaults); invoice numbers `SF/2026-27/000001` (counter table, gapless, restarts 1 April); `assign_invoice_number()` |
| `migrations/20261031002100_profile_on_signup` | trigger on `auth.users`: creates the `profiles` row (name only); backfills existing users |
| `migrations/20261031002200_audit_triggers` | one generic trigger writes `audit_log` (safe fields only, changed fields only) for 17 sensitive tables |
| `migrations/20261031002300_review_rating` | `check_review_eligibility()`; trigger keeping `products.rating_avg/rating_count` equal to approved reviews |
| `migrations/20261031002400_transition_order` | `transition_order()`: the only way `order_status` changes, with all side effects |
| `migrations/20261031002500_create_order_tx` | `create_order_tx()`: idempotent, re-quotes, snapshots, reserves stock, COD handling |
| `migrations/20261031002600_expiry_job` | `release_expired_reservations()` (the lazy release AND the 5-minute job), pg_cron schedule (guarded), daily `rate_limits` cleanup |
| `tests/manual/part_b_smoke_check` | 64 checks; creates labelled test rows, reports, then rolls everything back on purpose |

**Order life, in one picture.**
`create_order_tx` -> order `pending_payment` (online) or `confirmed` (COD) or `awaiting_confirmation` (COD, staff must confirm)
and stock RESERVED. Payment verified (step 4) -> `transition_order(..., 'confirmed')` -> stock SOLD. Never paid -> `release_expired_reservations`
-> `expired` and stock released. Cancelled before confirmation -> stock released; cancelled after -> stock put back by a ledger row.

**Who may call what.** All new functions are server only (EXECUTE for `service_role`). The browser never calls them; the Edge Functions of
step 4 do, after checking who the caller is and what they may do (e.g. an `orders.manage` check before `transition_order` for staff).

**Audit actor.** Edge Functions run as `service_role`, so `auth.uid()` is empty there. `transition_order` names the real actor with
`set_config('app.actor_id', ..., true)` and the audit trigger reads it. Other server functions that change audited tables should do the same.

**Still to come:** Edge Functions (step 4), demo seed (step 5), full database tests incl. RLS isolation (step 6).


## 14. Edge Functions (Phase 1, step 4)

**Status:** 33 files written (31 planned + 2 database migrations added). The TypeScript was type-checked against the shared files with a stand-in for the Supabase library; the shared pure code has 68 unit tests (passing, owner-reported, 185 in total with the older tests).
Nothing has run on Deno, Supabase, Razorpay or an email provider yet. The two newest migrations (002900, 003000) have not been run anywhere. See PROGRESS.md for what you do next.

**How a request flows.** `Deno.serve(handle(handler))` (http.ts) -> who is calling (`auth.ts`: signed-in user, guest token, or staff permission through `has_permission()`) -> rate limit (`rate-limit.ts` -> `edge_rate_limit`) -> input checks (`validate.ts`) ->
database work through `adminClient()` (service role, used only after the caller was checked) -> JSON answer, or `AppError` turned into the standard error body. Secrets are read only in `env.ts`; the Supabase library is imported only in `deps.ts`.

| File (under `supabase/`) | Purpose |
|---|---|
| `migrations/20261031002700_edge_rate_limit` | `edge_rate_limit()` counts hits per bucket and time window |
| `migrations/20261031002800_admin_staff_functions` | staff add / set role / disable / enable with last-owner guard and audit row |
| `migrations/20261031002900_refund_functions` | `refund_prepare`, `refund_finish` (refund limit, order payment status, return link) |
| `migrations/20261031003000_email_outbox_functions` | `email_outbox_claim`, `email_outbox_complete` |
| `functions/_shared/deps.ts` `errors.ts` `crypto.ts` `validate.ts` `http.ts` `env.ts` | the basics: one Supabase import, error codes, hashing and signatures, input checks, request wrapper, secrets |
| `functions/_shared/clients.ts` `auth.ts` `rate-limit.ts` `captcha.ts` | database clients, who is calling, rate limits, Turnstile check |
| `functions/_shared/razorpay.ts` `payments.ts` `order-access.ts` `after-paid.ts` | Razorpay calls and signatures, payment confirmation, guest tokens and ownership, once-per-payment hook (steps still unwired, P1-53) |
| `functions/_shared/csv.ts` | CSV reader and product import row checks (pure code) |
| `functions/_shared/email.ts` | email adapter (Resend first) and seven templates |
| `functions/validate-coupon` `create-order` `start-payment` `verify-payment` `razorpay-webhook` | checkout and payments |
| `functions/lookup-guest-order` `generate-order-token` | guest order access (CAPTCHA, rate limited) |
| `functions/admin-staff-actions` | staff management (staff.manage) |
| `functions/csv-import-validate` | checks a product CSV, writes nothing |
| `functions/create-refund` | Razorpay refund by staff (refunds.manage) |
| `functions/send-email` | outbox worker (secret header, run on a timer) |
| `functions/DEPLOY.md` | secrets and deploy commands |
| `tests/unit/edge-shared.test.js` | 68 unit tests: crypto, errors, validation, CSV |

**Two ways money and mail stay safe.** (1) Payment and refund changes happen inside database functions, so they are all-or-nothing, and each is safe to run twice (idempotency keys, unique constraints). (2) Customer emails are written to `email_outbox` first and sent later by a worker; a row is `sent` only after the provider accepted it.

**Known gaps (all logged):** refunds that Razorpay finishes later are not picked up (webhook ignores refund events, P1-51); after-paid steps not wired (P1-53); only the refund email is queued (P1-53); nothing here has run on a real service (P1-54).


## 15. Demo seed, Owner script and database tests (Phase 1, steps 5-6)

Everything here is **for the development project only**. Demo rows all carry `is_demo = true`, so they can be found and removed in one sweep before launch.

| File (under `supabase/`) | Purpose |
|---|---|
| `seed/demo/001_catalog.sql` | demo tax class, size guide, two-level categories, collections |
| `seed/demo/002_products.sql` | demo products, colors, images (placeholder paths), variants, category links, related products |
| `seed/demo/003_stock.sql` | demo inventory rows and the first stock movements |
| `seed/demo/004_commerce.sql` | demo coupons, shipping zone and rates, PIN codes, the store settings checkout needs |
| `seed/demo/005_content.sql` | demo articles, navigation, homepage sections, banner, announcement bar, content pages, FAQs |
| `seed/provision-owner.sql` | ONE-TIME script that makes one already signed-up user the Owner. Not a seed; never run by the seeds |
| `tests/db/t00_seed_check.sql` | seed sanity: every demo row flagged, prices and stock valid, a demo cart quotes correctly |
| `tests/db/t01_rls_isolation.sql` | a customer cannot read or change another customer's rows; visitors see only published data |
| `tests/db/t02_quote_cart.sql` | 94 checks: sale window edges, price override, tax threshold and rounding, CGST/SGST/IGST, shipping and COD, stock issues, coupon rules and limits, discount sharing, order totals |
| `tests/db/t03_orders_expiry.sql` | 49 checks: same idempotency key = one order, no double stock hold, no overselling, hold time, expiry job (online, COD, paid, coupon), pay-after-hold re-reserve, cancel puts stock back |
| `tests/db/t04_webhook_transitions.sql` | 41 checks: replayed webhook event refused by the database, payment rows need proof, all 60 illegal order moves refused, normal order path, invoice number, customer rules |

**How the tests work.** Each file is one SQL script. It builds its own rows (names start with T02, T03, T04 or similar, PIN codes 9999xx), runs its checks, and ends with a deliberate error that undoes everything. A good run shows a red error starting "ALL n CHECKS PASSED"; a bad run starts "FAILED:" and names the check. t02, t03 and t04 need no demo seed; t00 needs it. Checks that need a customer account are skipped (and counted) when no one has signed up yet.
**Not tested here:** the TypeScript Edge Functions (signature check, retry answers); those have unit tests only.

## 16. Phase 2: application layers and shared components (written; NOT run in a browser)

* **Layers:** pages -> services (`src/services/*`, 14 files plus `core/status-labels.js` and `core/bootstrap.js`) -> repositories (`src/repositories/registry.js` holds the active set; `getRepos()`) -> adapters. Only `src/adapters/backend/supabase/client.js` calls `createClient`. `src/adapters/backend/supabase/index.js` builds every Supabase repository and calls `setRepos` (the one wiring point). `src/adapters/memory/index.js` is the in-memory twin used by tests.
* **Adapters:** `adapters/backend/supabase/` (auth, pricing, catalog, content, profile, cart, wishlist, addresses, orders, returns-reviews-support, plus helpers errors/functions/query), `adapters/storage/supabase.js`, `adapters/payments/razorpay.js`.
* **Shared components** (`src/components/`): navbar, footer, drawer, modal, toast, icons, breadcrumbs, price, product-card, gallery, size-selector, color-selector, quantity-stepper, pagination (load more), states (empty, error, skeleton), form-field. Styles: `styles/components/` (navbar, footer, drawer, modal, toast, product-card, basics). `basics.css` holds buttons, price, gallery, selectors, stepper, load-more, states, skeleton and form fields. Components build DOM with `h()` only (no innerHTML).
* **Developer page:** `components-test.html` (project root) + `src/pages/components-test.js` + `src/styles/pages/components-test.css` render every component in every state with made-up sample data. It has no route entry and is `noindex`; remove or block it before launch (Phase 9).
* **Tests:** `tests/contract/*` (in-memory adapter), `tests/unit/cart-service.test.js`, `tests/unit/status-labels.test.js`. Last owner-reported run: 247 passed.

## 17. Phase 3: storefront browsing (written; NOT run in a browser except Batch 1 and /shop)

* **Pages (project root HTML + `src/pages/*.js`):** `index.html` (home), `shop.html`, `category.html`, `collection.html` (also serves /new-arrivals, /sale, /trending, /featured), `search.html`, `product.html`, `articles.html`, `article.html`, `404.html`. Every page script calls `initPage()` first, then draws into `<main>`; none talks to Supabase directly (services only).
* **One listing module:** `src/pages/lib/listing.js` (fetch with AbortController, load more, `?page=`, loading/empty/error states, hearts) is shared by shop, category, collection and search. `listing-state.js` (pure) converts query string <-> filters/sort/page. `scoped-listing-page.js` is the shared start-up for category and collection (slug lookup, breadcrumbs, heading, not-found state).
* **Product page:** `product.js` wires `createBuyBox` + `createGallery` (`pages/lib/product-gallery.js`) + `openLightbox` + `openSizeGuide` + `createFaqAccordion` + `createReviewsSection` + related products. Colour/size/stock rules are pure functions in `pages/lib/variant-select.js` (unit-tested). Colour lives in `?color=` (changed without reload; Back/Forward follow it). Stock, shipping/returns text, reviews and related products load after the page is drawn and each fails on its own.
* **Home:** `home.js` loads `homepage_sections`; `components/home-sections.js` maps section type -> renderer (hero, exploring, featured_collection, banner, new_arrivals).
* **Articles:** `articles.js` (index, category filter, load more) with `components/article-card.js`; `article.js` (detail, sanitized Markdown, "Shop this story", related). `components/share-links.js` (Web Share API with copy-link fallback). Written in an earlier chat; I have NOT seen these files (owner-reported).
* **404:** `not-found.js` + `404.html`: message, GET search form to /search, top-category links (left out if categories fail to load).
* **Styles:** component CSS in `styles/components/` (hero, editorial-feed, announcement-bar, listing-toolbar, filter-panel, quick-add, lightbox, buy-box, faq-accordion, reviews-section); page CSS in `styles/pages/` (home, listing, product, articles, not-found). `main.css` imports all of them in the `components` and `pages` layers (plan 033). Some component CSS files also declare `@layer` themselves and are imported by their own JS; that is harmless (the same file loads once).
* **Build check:** `scripts/check-assets.mjs` (`npm run check:assets`) fails the build when hero images are missing.
* **Not in Phase 3:** cart/checkout pages (4-5), account and review submission (6), SEO injection and JSON-LD (9), live search suggestions (optional, later).



## 18. Phase 4: authentication, cart and wishlist (written; `npm test` passed, pages NOT yet checked in a browser)
Plan: PLAN_P4_auth-cart-wishlist.md (all items done or withdrawn). Every CSS file below is imported by its own JS file, so `main.css` was not changed. Cross-tab sync is not a separate file: `cartService` and `wishlistService` already listen to the storage event.

| Area | Files |
|---|---|
| Auth components | `src/components/password-field.js` (+ `styles/components/password-field.css`), `captcha.js` (Turnstile, only when a site key exists), `auth-forms.js` (+ `auth-forms.css`) |
| Auth pages | `auth.html` + `src/pages/auth.js` (one template for /login, /signup, /forgot-password), `reset-password.html` + `reset-password.js`, `auth-callback.html` + `auth-callback.js`, `styles/pages/auth.css` |
| Cart | `src/pages/lib/cart-view-state.js` (pure logic), `src/components/cart-line.js`, `order-summary.js` (+ css each), `cart.html` + `src/pages/cart.js`, `styles/pages/cart.css` |
| Variant pictures | `getVariantDisplay` added to `adapters/backend/supabase/catalog.js` and `services/product-service.js` (test: `variant-display.test.js`) |
| Wishlist | `src/pages/lib/wishlist-view.js` (pure sort/filter), `src/components/wishlist-card.js` (+ css), `wishlist.html` + `src/pages/wishlist.js`, `styles/pages/wishlist.css` |
| Tests | `cart-view-state`, `cart-merge`, `wishlist-view`, `wishlist-merge`, `variant-display` (all in `tests/unit/`) |

Flow: login/signup/Google return through `/auth/callback`, which finishes the session and goes to the safe `?next=` path (`safeNextPath` and `buildLoginUrl` from `router.js`). The cart calls `quote_cart` after every change and cancels stale requests. Not in Phase 4: checkout/payment (Phase 5), account pages (Phase 6), admin MFA (Phase 7).

## 19. Phase 5: checkout, payments, order confirmation (written; NOT run in a browser, Supabase or Razorpay)
Plan: PLAN_P5_checkout-payments.md (items 001-028 done). Layering is unchanged: pages -> services -> repositories -> adapters -> Edge Functions.

| Area | Files |
|---|---|
| Pure helpers (+ tests) | `src/pages/lib/checkout-state.js`, `guest-order-access.js`, `payment-flow.js`, `reservation-timer.js`, `order-view.js`, `checkout-source.js` |
| Checkout components | `src/components/address-form.js`, `shipping-options.js`, `payment-methods.js`, `checkout-summary.js` (each with its CSS) |
| Checkout page | `checkout.html` + `src/pages/checkout.js`, `styles/pages/checkout.css` |
| Buy Now | `src/services/buy-now-service.js` (quote and create an order from one explicit line; the cart is never touched) |
| Confirmation and tracking | `src/components/order-details.js` (+ css, shared with Phase 6), `order-confirmation.html` + `.js` + css, `track-order.html` + `.js` + css |
| Edits to existing files | `scripts/hosting.mjs` (Razorpay origins in the CSP), `src/adapters/payments/razorpay.js` (verifyPayment sends the guest token), `src/adapters/backend/supabase/orders.js` (getForConfirmation uses get-order-by-token) |
| Server | `supabase/functions/get-order-by-token/index.ts` (new), `supabase/functions/_shared/after-paid.ts` (steps added) |

Online payment flow: create-order (idempotency key) -> start-payment -> Razorpay hosted checkout -> verify-payment (and the webhook as backup) -> after-paid runs once on the first confirmation. COD: create-order only.
Guest access: the browser keeps the access token per order number in sessionStorage; the confirmation link opens the order through get-order-by-token. The database stores only the token hash; wrong order and wrong token both answer NOT_FOUND.
after-paid steps: `customer_email` (email_outbox row, dedupe_key `order_placed:<orderId>`), `admin_notification` (notifications row for orders.view), `clear_cart` (only the ordered variants, signed-in users). Each is safe to run twice; a failing step never blocks the others.
Not in Phase 5: account pages (Phase 6), admin (Phases 7-8), SEO (Phase 9).

**Added after the first browser checks (6 Nov 2026):** `address-form.js` + css (phone box lines up with Full name), `orders.js` (server rows converted to the app's order shape for get-order-by-token and lookupGuest), `order-details.js` (empty blocks no longer print "null"), `supabase/functions/create-order/index.ts` (queues the `order_placed` email for COD orders, same dedupe key as after-paid), `checkout-summary.js` (a picture that fails to load is replaced by the empty placeholder; the cause of the broken picture is still unknown).

## 20. Phase 6: account, returns, support, reviews, content pages (written; NOT run in a browser)
- Pure helpers (`src/pages/lib/`): account-nav, order-actions, return-flow-state, support-form-state, review-form-state, content-toc, each with a test in `tests/unit/`.
- Server: migrations `20261106000100` (customer columns on orders), `000200` (staff notes hidden), `000300` (submit_review_tx), `000400` (create_ticket_tx, reply_ticket_tx), `000500` (create_return_tx, return_restock); Edge Functions cancel-order, submit-return, submit-review, submit-support, reply-support, request-account-deletion; DB test `supabase/tests/db/t05_account_access.sql`.
- Account: ONE template `account.html` + `src/pages/account.js` load section modules from `src/pages/account/` (profile, orders, order, addresses, returns, support, settings) inside `src/components/account-shell.js`. Styles: `styles/pages/account*.css`, `styles/components/account-shell.css`.
- Components: `return-flow.js`, `review-form.js`, `invoice-print.js` (each with its css).
- Public pages: `contact.html` + `contact.js`, `page.html` + `page.js` (/pages/<slug>), seed `supabase/seed/content_pages_templates.sql`, footer wired to content pages (041).
- Edited existing files: adapters `returns-reviews-support.js`, `profile.js`; services return, support, review, profile; `product.js` (review modal); `account/order.js` (invoice button); `routes.config.js` (/account/profile).

## 21. Phase 7: admin foundation (written; main pages checked in a browser; two small bugs fixed 10 Nov 2026, see DECISIONS_LOG P7-22, not re-checked)

**Status (10 Nov 2026):** all 5 batches written; `npm test` 49 files / 523 tests passed and the token check passed (274 files), owner-reported. Browser check by the owner (owner-reported): login, MFA set-up, access check, layout, notifications bell, dashboard, staff list (role Owner) and activity log all load. OPEN: the QR code on the Security page is a black square (plan 058), the top bar shows "Staff" instead of "Owner" (plan 059), the Console and the ESLint part of `npm run lint` were not reported, and the Batch 5 actions (invite, add, change role, disable, mark read, dismiss, log filters) are not tested yet. See DECISIONS_LOG P7-19 to P7-21.

**How an admin page works.** Each page is a real file `admin/<name>.html` with its own script in `src/admin/pages/`. The script calls `initAdminPage()` (`src/admin/guard.js`): signed in? authenticator enrolled and verified (aal2)? staff? allowed on this page (`PAGE_PERMISSIONS` in `nav-config.js`)? Then `mountAdminLayout({ ctx, title })` draws the sidebar, top bar, breadcrumbs and main area. Everything the browser shows is a convenience; the database (RLS, `has_permission()`, aal2) decides what can be read or changed.

**Data path.** page -> `src/services/admin-*-service.js` -> `getRepos().auth.<method>` -> `src/adapters/backend/supabase/admin-*.js`. All admin adapters are merged into the existing `auth` repository in `adapters/backend/supabase/index.js`, so `registry.js` and `types.js` were not changed.

| Area | Files |
|---|---|
| Pure helpers (`src/admin/lib/`) | `table-state.js`, `date-range.js`, `breadcrumbs.js`, `edit-conflict.js`, `nav-config.js`, `guard-state.js`, `layout-state.js`, `dashboard-model.js`, `notification-model.js`, `audit-model.js`, `staff-model.js` (each has a test in `tests/unit/`) |
| Access | `src/admin/guard.js`, `src/services/admin-access-service.js`, MFA and `whoAmI` in `adapters/backend/supabase/auth.js`, `admin/login.html`, `admin/security.html`, `admin/access-denied.html` (+ scripts in `src/admin/pages/`), migration `20261110000100_admin_whoami.sql` |
| Layout and components | `src/admin/layout.js`, `src/admin/components/` (`data-table`, `drawer`, `confirm-dialog`, `date-range-picker`, `empty-state`, `stat-card`, `notifications-bell`), CSS in `src/styles/admin/` (`layout`, `data-table`, `drawer`, `confirm-dialog`, `date-range-picker`, `cards`, `dashboard`, `notifications`, `activity-log`, `staff`) |
| Dashboard | migration `20261110000200_admin_dashboard_rpcs.sql`, `adapters/backend/supabase/admin-analytics.js`, `services/admin-analytics-service.js`, `admin/index.html`, `pages/dashboard.js`, `supabase/tests/db/t06_admin_access.sql` |
| Notifications bell | `adapters/backend/supabase/admin-notifications.js`, `services/admin-notification-service.js`, `components/notifications-bell.js` (mounted by `layout.js` when the person holds `notifications.view`) |
| Activity log | `adapters/backend/supabase/admin-audit.js`, `services/admin-audit-service.js`, `admin/activity-log.html`, `pages/activity-log.js` (read-only) |
| Staff (Owner) | `adapters/backend/supabase/admin-staff.js`, `services/admin-staff-service.js`, `admin/staff.html`, `pages/staff.js` (changes only through the Edge Function `admin-staff-actions`) |

**Not in Phase 7:** all admin modules (Phase 8), a full notifications page `admin/notifications.html` (Phase 8), SEO (Phase 9). Links inside notifications point to Phase 8 pages (`order-details.html`, `request-details.html`, `product-edit.html`) that do not exist yet.

## 22. Phase 8-A: categories, collections, navigation (written; migration and t07 RUN and passed, owner-reported 11 Nov 2026; admin pages NOT run in a browser)

Data path: page -> service -> `getRepos().auth.<method>` -> Supabase adapter -> database functions (permission-checked inside the database). Helpers in `src/admin/lib` are pure and unit-tested (`npm test` 53 files / 568 tests, owner-reported).

| File | What it does |
|---|---|
| `src/admin/lib/slug.js` (+ test) | make and check slugs; list of the 4 alias collection slugs |
| `src/admin/lib/category-tree.js` (+ test) | two-level tree, parent rule, move, sort orders |
| `src/admin/lib/catalog-admin-model.js` (+ test) | form checks for category and collection, SEO limits, visibility, delete blocker |
| `src/admin/lib/navigation-model.js` (+ test) | menu item checks and link rule |
| `supabase/migrations/20261111000100_admin_catalog_rpcs.sql` | SEO columns, alias guard, reorder, product assignment, usage count, safe delete (RUN, owner-reported) |
| `supabase/tests/db/t07_admin_catalog.sql` | 24 checks (PASSED, owner-reported) |
| `src/adapters/backend/supabase/admin-categories.js`, `admin-navigation.js`, `admin-catalog-errors.js` | repository methods merged into `auth` by `index.js` |
| `src/services/admin-catalog-service.js`, `admin-navigation-service.js` | adminCatalogService, adminNavigationService |
| `src/admin/components/sorted-tree.js` (added, 025) | two-level list with Move up / Move down buttons (no drag and drop) |
| `admin/categories.html`, `src/admin/pages/categories.js`, `src/styles/admin/categories.css` | Categories page; the CSS also holds the shared tree and table classes |
| `admin/collections.html`, `src/admin/pages/collections.js` | Collections page (client-side search and status filter; product assignment drawer) |
| `admin/navigation.html`, `src/admin/pages/navigation.js`, `src/styles/admin/navigation.css` | Navigation page |
| `src/admin/lib/nav-config.js` (edited) | `collections` added to the Catalog group; a missing label no longer crashes the sidebar |

**Not in 8-A:** products, inventory, orders and the other Phase 8 modules; image upload (the forms take a storage path); product assignment UI for categories (the service has it).

## Phase 8-B: Products (admin)

| File | What it does |
|---|---|
| `src/admin/lib/product-model.js` (+ test) | form checks: name, slug, prices in paise, sale price and dates, SEO length, status, publish time; `stateOf`, `currentPriceMinor`, `discountPercent` |
| `src/admin/lib/variant-model.js` (+ test) | colours, size matrix, SKU rows, stock and weight checks, duplicate detection |
| `src/admin/lib/product-images-model.js` (+ test) | picture limits (12), types, sizes, three WebP widths, ordering, alt text |
| `src/admin/lib/product-bulk.js` (+ test) | bulk action checks, price and sale maths in basis points, `planBulk` preview |
| `src/admin/lib/product-csv.js` (+ test) | CSV template, export text, file checks, `rowsFromCsv`, preview grouping |
| `src/admin/lib/download-text.js` (added, 033) | saves text as a file in the browser (CSV template and export) |
| `supabase/migrations/20261111000200_admin_product_rpcs.sql` | permission-checked save (with variants, images, FAQs, version check), duplicate, status change, safe delete, bulk actions |
| `supabase/migrations/20261111000300_admin_product_import.sql` (added, 032) | CSV import commit: all rows or none |
| `supabase/tests/db/t08_admin_products.sql` | database test (31 checks; owner reported it passed) |
| `src/adapters/backend/supabase/admin-products.js` | list, get, save, duplicate, status, delete, bulk, import, export, `previewAdminProductImport` (calls Edge Function `csv-import-validate`); merged into `auth` repository |
| `src/adapters/storage/admin-product-images.js` | upload, remove and public link of product pictures; merged into `storage` repository |
| `src/services/admin-product-service.js` | `adminProductService` |
| `admin/products.html`, `src/admin/pages/products.js`, `src/admin/components/product-import.js`, `src/styles/admin/products.css` | product list (data-table, bulk bar, export) and the CSV import drawer |
| `admin/product-create.html`, `admin/product-edit.html`, `src/admin/pages/product-form.js` | shared create and edit page script |
| `src/admin/components/product-form-basics.js`, `-pricing.js`, `-variants.js`, `-images.js`, `-details.js`, `src/styles/admin/product-form.css` | the five form sections and their styles |

`src/admin/lib/nav-config.js` needed no change: `product-create` and `product-edit` were already in `PAGE_PERMISSIONS` and the Products link was already in the sidebar.

**Not in 8-B:** inventory screens (stock changes after the first save), orders and later modules. Per-product featured/trending flags are cut (D15): use collections.

## Phase 8-C: Inventory (admin) (written; migration 20261111000400 and t09 RUN and passed, owner-reported 11 Nov 2026; page NOT run in a browser; Batch 1 tests not run with the real `npm test`)

| File | Purpose |
|---|---|
| `src/admin/lib/inventory-model.js` | stock rules: add, remove, set a counted number; reasons; never below reserved; threshold; status (out, low, ok); available |
| `src/admin/lib/inventory-csv.js` | the inventory report as safe CSV text |
| `tests/unit/inventory-model.test.js`, `tests/unit/inventory-csv.test.js` | unit tests (17 checks passed in the stand-in runner only) |
| `supabase/migrations/20261111000400_admin_inventory_rpcs.sql` | `admin_inventory_adjust`, `admin_inventory_set_threshold`, `admin_inventory_list`, `admin_inventory_history`, `admin_inventory_stockouts` (all permission-checked, all in one transaction) |
| `supabase/tests/db/t09_admin_inventory.sql` | database test (29 checks; owner reported it passed) |
| `src/adapters/backend/supabase/admin-inventory.js` | repository methods merged into `auth` by `index.js` (`index.js` edited) |
| `src/services/admin-inventory-service.js` | `adminInventoryService` |
| `admin/inventory.html`, `src/admin/pages/inventory.js`, `src/admin/components/inventory-adjust.js`, `src/admin/components/inventory-history.js`, `src/styles/admin/inventory.css` | the Inventory page, the change-stock drawer, the history drawer and the "products that run out often" list |

`src/admin/lib/nav-config.js` and `breadcrumbs.js` needed no change (the `inventory` page key and sidebar link already existed).
**Not in 8-C:** orders and later modules. Returns restock stays in the return flow (credited once per return item by a database index).

## Phase 8-D: Orders (admin) (written; migration 20261111000500 and t10 RUN and passed (27 checks), owner-reported 11 Nov 2026; pages NOT run in a browser; Batch 1 tests not run with the real `npm test`)

| File | Role |
|---|---|
| `src/admin/lib/order-model.js` | pure rules: staff moves, labels, the 13 filters, reason / tracking / note checks, alerts |
| `src/admin/lib/orders-csv.js` | orders as safe CSV text (`ordersCsv`, `rupees`, `safeCell`) |
| `tests/unit/order-model.test.js`, `tests/unit/orders-csv.test.js` | unit tests for the two files above (stand-in runner: 14 checks) |
| `supabase/migrations/20261111000500_admin_orders_rpcs.sql` | `admin_orders_list`, `admin_order_get`, `admin_order_mark_viewed`, `admin_order_change_status` (calls `transition_order`), `admin_order_set_tracking`, `admin_order_add_note` |
| `supabase/tests/db/t10_admin_orders.sql` | 27 database checks (passed) |
| `src/adapters/backend/supabase/admin-orders.js` | repository, merged into `auth` in `index.js` (edited) |
| `src/services/admin-order-service.js` | `adminOrderService` |
| `admin/orders.html`, `src/admin/pages/orders.js` | list: search, 13 filters, sort, pages, count cards, Export CSV |
| `admin/order-details.html`, `src/admin/pages/order-details.js` | one order in full |
| `src/admin/components/order-actions.js` | status buttons, tracking form, staff note form |
| `src/admin/components/order-timeline.js` | history list |
| `src/styles/admin/orders.css` | page styles (semantic tokens only) |

Flow: page -> `adminOrderService` -> `auth` repository -> database function (checks `orders.view` / `orders.manage` and the second factor). No file writes `order_status` or `payment_status`.
**Not in 8-D:** returns and refunds processing (the details page only shows related rows), payments (manual COD reconciliation), customers, and later modules.

## Phase 8-E: Returns and Refunds (admin) (written; migration 20261111000600 RAN and t11 PASSED (42 checks), owner-reported 11 Nov 2026; pages NOT run in a browser; unit tests not run with the real `npm test`)

| File | Role |
|---|---|
| `src/admin/lib/return-model.js` | pure rules: review steps, labels, filters, decision / refund / note checks, refundable amount, return-window words |
| `src/admin/lib/returns-csv.js` | returns as safe CSV text (`returnsCsv`, `rupees`, `safeCell`) |
| `tests/unit/return-model.test.js`, `tests/unit/returns-csv.test.js` | unit tests for the two files above (stand-in runner: 16 checks) |
| `supabase/migrations/20261111000600_admin_returns_rpcs.sql` | `admin_returns_list`, `admin_return_get`, `admin_return_change_status`, `admin_return_mark_received`, `admin_return_refund_begin`, `admin_return_refund_abort`, `admin_return_add_note` (+ private `queue_return_update`) |
| `supabase/tests/db/t11_admin_returns.sql` | 42 database checks (passed) |
| `src/adapters/backend/supabase/admin-returns.js` | repository, merged into `auth` in `index.js` (edited); also calls the `create-refund` Edge Function |
| `src/services/admin-return-service.js` | `adminReturnService` |
| `admin/returns.html`, `src/admin/pages/returns.js` | list: search, status and type filters, sort, pages, count cards, Export CSV |
| `admin/return-details.html`, `src/admin/pages/return-details.js` | one request in full |
| `src/admin/components/return-actions.js` | review buttons, item received, refund form, staff note form |
| `src/styles/admin/returns.css` | extra page styles (reuses `orders.css`; semantic tokens only) |

Flow: page -> `adminReturnService` -> `auth` repository -> database function (checks `returns.view` / `returns.manage` / `refunds.manage` and the second factor). Refund flow: `admin_return_refund_begin` (sets refund_processing, creates no refund) -> `create-refund` Edge Function (the ONLY thing that creates a refund) -> on a definite failure `admin_return_refund_abort`; after a NETWORK error nothing is undone and the page resends the SAME idempotency key. No file lets staff set `refund_processing` or `refunded` by hand.
**Not in 8-E:** Payments (COD refunds), Customers, Support, exchanges (deferred D17), showing evidence photos.

## Phase 8-F: Customers (admin) (ALL FILES WRITTEN; migration 20261111000700 RAN and t12 PASSED (32 checks), owner-reported 11 Nov 2026; Edge Function deploy not reported; pages written, NOT run in a browser; unit tests not run with the real `npm test`)

| File | Role |
|---|---|
| `src/admin/lib/customer-model.js` | pure rules: status words, filters, sort fields, status-change / note / name-and-phone checks, permission checks, display words |
| `src/admin/lib/customers-csv.js` | customers as safe CSV text (`customersCsv`, `rupees`, `safeCell`, `indiaDate`) |
| `tests/unit/customer-model.test.js`, `tests/unit/customers-csv.test.js` | unit tests for the two files above (stand-in runner: 21 checks) |
| `supabase/migrations/20261111000700_admin_customers_rpcs.sql` | adds `profiles.account_status`, `status_reason`, `status_changed_at`, `status_changed_by`; guard trigger `trg_profiles_guard_status`; table `customer_events` (append-only, staff only); functions `admin_customers_list`, `admin_customer_get`, `admin_customer_update_profile`, `admin_customer_add_note`, `admin_customer_set_status_for` (service role only) and private `customer_stats`, `customer_audit` |
| `supabase/tests/db/t12_admin_customers.sql` | 32 database checks (passed) |
| `src/adapters/backend/supabase/admin-customers.js` | repository, merged into `auth` in `index.js` (edited); status change calls the Edge Function |
| `src/services/admin-customer-service.js` | `adminCustomerService` |
| `supabase/functions/admin-customer-actions/index.ts` | status change plus login block (ban) or unblock; undoes the status if the ban fails |

Flow: page -> `adminCustomerService` -> `auth` repository -> database function (checks `customers.view` / `customers.manage` and the second factor). Status flow: page -> `admin-customer-actions` Edge Function (checks `customers.manage`) -> `admin_customer_set_status_for` (rules, history row, audit row) -> auth ban or unban.
Pages (Batch 3, written, NOT run in a browser):

| File | Role |
|---|---|
| `admin/customers.html`, `src/admin/pages/customers.js` | list: search, "Show" filter, sort, paging, count cards, Export CSV |
| `admin/customer-details.html`, `src/admin/pages/customer-details.js` | one customer: details, orders, returns, support requests, addresses, deletion requests, staff history |
| `src/admin/components/customer-actions.js` | edit name and phone, change account status (reason for restrict/disable), add a staff note |
| `src/styles/admin/customers.css` | extras only (alerts, address cards); reuses `a-orders__*` and `a-timeline__*` |

**Not in 8-F:** Support inbox, impersonation (never built), blocking orders for restricted accounts, guest orders on a customer.

## Phase 8-G: Support inbox / Requests (admin) (ALL 17 FILES WRITTEN; migration 20261111000800 RAN and t13 PASSED (33 checks), owner-reported 11 Nov 2026; Edge Function deploy not reported; pages written, NOT run in a browser; unit tests not run with the real `npm test`)

Files, in build order:
- `src/admin/lib/support-model.js` (+ `tests/unit/support-model.test.js`): status, priority and category words, filters, sort fields, allowed status moves, validators (assignee, priority, status, note, reply), alerts, email-state words.
- `src/admin/lib/support-csv.js` (+ `tests/unit/support-csv.test.js`): request export as safe CSV text.
- `supabase/migrations/20261111000800_admin_support_rpcs.sql`: list with filters and counts, one request in full, assign, priority, status, private note, `admin_support_reply_for`.
- `src/adapters/backend/supabase/admin-support.js`, `src/adapters/backend/supabase/index.js` (edited), `src/services/admin-support-service.js` (`adminSupportService`).
- `supabase/tests/db/t13_admin_support.sql` (33 checks, passed).
- `supabase/functions/admin-support-reply/index.ts`: the staff reply; queues ONE `email_outbox` row (template `support_reply`) only when email is configured, otherwise the reply is saved as `not_sent`.
- Pages: `admin/requests.html` + `src/admin/pages/requests.js` (list, search, two filters, sort, paging, count cards, Export CSV); `admin/request-details.html` + `src/admin/pages/request-details.js` (whole request and conversation, honest email state per staff reply, private notes marked "Staff only", staff history); `src/admin/components/support-actions.js` (reply, status, assign, priority, private note; buttons off while sending); `src/styles/admin/requests.css` (extras only, reuses `a-orders__*` and `a-timeline__*`).
Rules kept: private notes are never shown to customers; a reply is "emailed" only after the worker marked it sent; every change needs `support.manage` (checked in the database) and writes an audit row; counts come from the database.

## Phase 8-H: Coupons / Promotions (admin) (ALL 14 FILES WRITTEN; migration 20261111000900 RAN and t14 PASSED (42 checks), owner-reported; pages NOT run in a browser)
Scope: PART 7 section 10. The browser only previews; `quote_cart` and `create_order_tx` stay the ONLY place a discount is calculated (D09).
- `src/admin/lib/coupon-model.js`, `src/admin/lib/coupons-csv.js` + `tests/unit/coupon-model.test.js`, `tests/unit/coupons-csv.test.js`: state words, filters, sort fields, form checks (rupees to paise, India time to UTC), plain-words summary, soft warnings, safe CSV.
- `supabase/migrations/20261111000900_admin_coupons_rpcs.sql`: view `private.admin_coupon_base` (worked-out state and used count), `admin_coupons_list`, `admin_coupon_get`, `admin_coupon_save` (version check), `admin_coupon_set_active`, `admin_coupon_delete`. All need `coupons.manage` and a verified second factor.
- `src/adapters/backend/supabase/admin-coupons.js`, `src/adapters/backend/supabase/index.js` (edited), `src/services/admin-coupon-service.js` (`adminCouponService`).
- `supabase/tests/db/t14_admin_coupons.sql` (42 checks, passed).
- Pages: `admin/coupons.html` + `src/admin/pages/coupons.js` (count cards, search, Show filter, sort, paging, Export CSV, create/edit drawer, switch on/off, delete unused), `src/admin/components/coupon-form.js` (the form with the live summary), `src/styles/admin/coupons.css`.
Rules kept: a used coupon is never deleted and keeps its code (it can be switched off); every write needs `coupons.manage` and writes an audit row (confirmed by t14); edits use the version check (D35); counts and states come from the database.

## Phase 8-I: Reviews moderation (admin) (ALL 14 FILES WRITTEN; migration 20261111001000 RAN and t15 PASSED (32 checks), owner-reported 11 Nov 2026; pages NOT run in a browser; unit tests not run with the real `npm test`)

Scope: PART 7 section 11 and D16. Public ratings come only from APPROVED reviews; the existing trigger recalculates them, this module never does.
- Pure rules: `src/admin/lib/review-model.js` (states, allowed moves, reason and note checks, stars, excerpt, customer reference), `src/admin/lib/reviews-csv.js`; tests `tests/unit/review-model.test.js`, `tests/unit/reviews-csv.test.js`.
- Data: `supabase/migrations/20261111001000_admin_reviews_rpcs.sql` (list with counts, one review, moderate, private note), `src/adapters/backend/supabase/admin-reviews.js`, `src/adapters/backend/supabase/index.js` (merge), `src/services/admin-review-service.js` (`adminReviewService`), `supabase/tests/db/t15_admin_reviews.sql`.
- Pages: `admin/reviews.html`, `src/admin/pages/reviews.js` (table, filter, sort, paging, Export CSV, review drawer), `src/admin/components/review-actions.js` (approve, hide, reject, back to waiting, private note), `src/styles/admin/reviews.css`.
- Flow: page -> `adminReviewService` -> `getRepos().auth` -> database functions, which check `reviews.moderate`, the version, the allowed move, and write the audit entry.

## Phase 8-J: Content (admin) (ALL 24 PLAN ITEMS WRITTEN; migration 20261111001100 and t16 written, owner run NOT reported; pages NOT run in a browser; unit tests not run with the real `npm test`)

Scope: PART 7 section 9 and D14. Articles, content pages, homepage sections, banners and announcement bars, with draft / publish / unpublish / archive. Bodies are Markdown only; nothing the user types is ever published as HTML or JavaScript.
- Pure rules: `src/admin/lib/content-model.js` (states, allowed moves, text/slug/link/image checks, scheduling words), `src/admin/lib/section-model.js` (section types, banner and bar checks, order move), `src/admin/lib/article-model.js` (article and page form checks); tests `tests/unit/content-model.test.js`, `section-model.test.js`, `article-model.test.js`.
- Data: `supabase/migrations/20261111001100_admin_content_rpcs.sql` (list, get, save, set state, set active, reorder, delete for article | page | section | banner | announcement), `src/adapters/backend/supabase/admin-content.js`, `src/adapters/backend/supabase/index.js` (merges the content and the content-image repositories), `src/services/admin-content-service.js` (`adminContentService`), `supabase/tests/db/t16_admin_content.sql` (69 checks), `src/adapters/storage/admin-content-images.js` (upload to bucket `content-images`, JPG/PNG/WebP, 2 MB).
- Pages: `admin/articles.html` + `src/admin/pages/articles.js`; `admin/pages.html` + `src/admin/pages/pages.js`; `admin/content.html` + `src/admin/pages/content.js` (tabs: sections, banners, announcement bars).
- Components: `src/admin/components/markdown-editor.js` (Write / Preview, preview through `renderMarkdown()`), `article-form.js` (articles and pages), `section-form.js` (section and banner), `announcement-form.js`. Styles: `src/styles/admin/content.css` (tokens only).
- Flow: page -> `adminContentService` -> `getRepos().auth` -> database functions, which check `content.manage`, the second factor, the version (D35), and write the audit entry. The only direct repository call from a page is the picture upload in `content.js` (`getRepos().storage.uploadAdminContentImage`).
- "Scheduled" is worked out (published with a future publish time), never stored. Only articles can be scheduled; banners cannot start later.

## Phase 8-K: Shipping (admin) (ALL 17 PLAN ITEMS WRITTEN; migration 20261111001200 and t17 written, owner run NOT reported; pages NOT run in a browser; unit tests not run with the real `npm test`)

Scope: PART 7 section 12. Shipping zones, delivery rates (charge, free-delivery level, delivery days), serviceable PIN codes (with Cash on Delivery yes/no) and the Cash on Delivery charge. Manual tracking stays on the order page (8-D). Payments and later modules are not part of this step.
- Pure rules: `src/admin/lib/shipping-model.js` (rupees <-> paise, zone / rate / Cash on Delivery charge checks, plain-words wording), `src/admin/lib/pincode-model.js` (PIN check, official state names, pasted-list reader, summary); tests `tests/unit/shipping-model.test.js`, `tests/unit/pincode-model.test.js`.
- Data: `supabase/migrations/20261111001200_admin_shipping_rpcs.sql` (overview, PIN list, save / switch / safe-delete for zones and rates, bulk PIN save and change, Cash on Delivery charge), `src/adapters/backend/supabase/admin-shipping.js`, `src/adapters/backend/supabase/index.js` (merges it), `src/services/admin-shipping-service.js` (`adminShippingService`), `supabase/tests/db/t17_admin_shipping.sql` (47 checks), `src/adapters/shipping/provider-interface.js` (empty provider interface for later; manual tracking only, D21).
- Page: `admin/shipping.html` + `src/admin/pages/shipping.js` (Cash on Delivery charge, zones, rates, PIN codes).
- Components: `src/admin/components/zone-form.js`, `rate-form.js`, `pincode-panel.js`. Styles: `src/styles/admin/shipping.css` (tokens only).
- Flow: page -> `adminShippingService` -> `getRepos().auth` -> database functions, which check `shipping.manage`, the second factor, the version (D35), and write the audit entry (one row per bulk PIN change). The real shipping price is still worked out only by `quote_cart`; changing a rate never changes orders already placed.

## Phase 8-L: Payments (admin) (ALL 14 PLAN ITEMS WRITTEN; migration 20261111001300 and t18 written, owner run NOT reported; page NOT run in a browser; unit tests not run with the real `npm test`)
Scope: PART 7 section 13 only. Creating refunds stays in Returns (8-E). Analytics and Settings are next.
- Pure rules: `src/admin/lib/payment-model.js` (status words and colours, filters, refund and failure wording, reconcile rule, note check, summary definitions), `src/admin/lib/payments-csv.js` (CSV safe against spreadsheet formulas); tests `tests/unit/payment-model.test.js`, `tests/unit/payments-csv.test.js`. Real `payments.status` values are created, pending, paid, failed (migration 20261031000600).
- Data: `supabase/migrations/20261111001300_admin_payments_rpcs.sql` (list with count cards, one payment in full without the webhook payload, summary for a date range, Cash on Delivery reconcile, private note), `src/adapters/backend/supabase/admin-payments.js`, `src/adapters/backend/supabase/index.js` (merges it), `src/services/admin-payment-service.js` (`adminPaymentService`), `supabase/tests/db/t18_admin_payments.sql` (34 checks).
- Page: `admin/payments.html` + `src/admin/pages/payments.js` (summary with date range and plain definitions, count cards, list, search, filters, sort, paging, Export CSV, details drawer). Component: `src/admin/components/payment-actions.js`. Styles: `src/styles/admin/payments.css` (tokens only).
- Flow: page -> `adminPaymentService` -> `getRepos().auth` -> database functions, which check `payments.view` / `payments.reconcile` and the second factor. Payment status comes only from the provider (webhooks); staff can only mark Cash on Delivery collected (after the order shipped) or not collected, and add private notes. Notes and reconcile history are stored as `order_events` (payment_note, cod_collected, cod_not_collected). The payments table has an audit trigger.

## Phase 8-M: Analytics / Reports (admin) (ALL 15 PLAN ITEMS WRITTEN; migration 20261111001400 and t19 written, owner run NOT reported; page NOT run in a browser; unit tests not run with the real `npm test`)
Scope: PART 7 section 14 only. The dashboard (Phase 7) is unchanged. Settings is the next module. No third-party analytics (D24).
- Pure rules: `src/admin/lib/report-model.js` (the 12 reports, plain definitions, columns, day / week / month grouping, number formatting, totals row; EDITED in Batch 2 so wording and labels match the database), `src/admin/lib/reports-csv.js` (CSV with the date range and the definition at the top, safe against spreadsheet formulas); tests `tests/unit/report-model.test.js`, `tests/unit/reports-csv.test.js`.
- Data: `supabase/migrations/20261111001400_admin_reports_rpcs.sql` (one function `admin_report_get(report, query)` for all 12 reports, permission `analytics.view` with the second factor, read only; helper `private.report_series`), `src/adapters/backend/supabase/admin-reports.js`, `src/services/admin-report-service.js`, `src/adapters/backend/supabase/index.js` (edited: merges the repository into `auth`), `supabase/tests/db/t19_admin_reports.sql` (33 checks).
- Page: `admin/analytics.html` + `src/admin/pages/analytics.js` (report picker, date range, grouping, definition, table with totals row, demo-data box, Export CSV). Component: `src/admin/components/report-table.js`. Styles: `src/styles/admin/analytics.css` (tokens only). The sidebar entry and the permission already existed in `nav-config.js` (page key `analytics`).
- Flow: page -> `adminReportService` -> `getRepos().auth.getAdminReport` -> `admin_report_get`, which checks the permission FIRST, validates the dates (at most 731 days; day grouping at most 366 days) and does all the arithmetic. The browser only formats numbers, writes labels, adds the totals row and builds the CSV from the rows it already loaded. Demo rows (`is_demo`) are left out unless chosen (D23). Dates are India calendar days, both ends included.
- Reports: revenue, orders, aov, products (top 20), categories (top 20), low_stock (now, no dates, up to 500), acquisition, returning, coupons (up to 100), cancellations, refunds, payment_failures. Period reports return every period in the range with real zeros.

## Phase 8-N: Store Settings (admin) (ALL 14 PLAN ITEMS WRITTEN; migration 20261111001500 written and t20 written, owner run NOT reported; page written and NOT run in a browser)
- Scope: PART 7 section 16 only. Permission `settings.manage` (checked in the database, with the verified second factor). The COD charge is NOT here: the Shipping page owns it (one place only).
- Database: `supabase/migrations/20261111001500_admin_settings_rpcs.sql` (`private.admin_setting_rule` = the allow-list of 22 keys with scope and limits, `private.admin_setting_clean` = value rules, `admin_settings_list()`, `admin_settings_save(p_changes)`). Saves are all-or-nothing, use the settings `version` column (D35) and an empty value removes the setting. Audit rows come from the existing triggers on `settings_public` / `settings_private` (private: key and version only, never the value). Test: `supabase/tests/db/t20_admin_settings.sql` (48 checks).
- Code: `src/adapters/backend/supabase/admin-settings.js` (repository), `src/services/admin-settings-service.js` (`adminSettingsService`), `src/adapters/backend/supabase/index.js` (edited: merges the repository into `auth`), `src/admin/lib/settings-model.js` (sections, fields, value rules mirrored from the database, read-only facts, change list), `src/admin/lib/integration-guide.js` (names of secrets only), tests `tests/unit/settings-model.test.js` and `tests/unit/integration-guide.test.js`.
- Page: `admin/settings.html` + `src/admin/pages/settings.js` (six sections that save one by one, read-only facts, Integrations guide). Component: `src/admin/components/settings-form.js`. Styles: `src/styles/admin/settings.css` (tokens only). The sidebar entry, breadcrumb and permission already existed (page key `settings`).
- Flow: page -> `adminSettingsService` -> `getRepos().auth.getAdminSettings / saveAdminSettings` -> `admin_settings_list` / `admin_settings_save`. The browser checks and explains; the database repeats every rule. Secrets (API keys, webhook secrets) are never read, shown or stored: Integrations only names where each one goes.

## Phase 9: Hardening and launch readiness (ALL 23 PLAN ITEMS WRITTEN; nothing run in a browser, on Netlify or by the real `npm test`; database tests t21 and t22 written, run NOT reported)

**Search tags and sitemap.** Product, category, collection, article and page HTML is completed by a Netlify Edge Function that reads ONE read-only database function (anon key, published rows only), so crawlers and link previews see real content. `/sitemap.xml` comes from a second Edge Function and a second database function. Drafts, archived and future-scheduled rows are never returned (t21).

| File | Purpose |
|---|---|
| `src/core/seo-tags.js` (+ `tests/unit/seo-tags.test.js`) | pure code: title, description, canonical, Open Graph, JSON-LD (Product, BreadcrumbList, Article, Organization), safe head HTML |
| `supabase/migrations/20261111001600_seo_public_reads.sql` | `seo_page_data(kind, slug)` and `seo_sitemap_urls()`; read only; anon may run; no private fields |
| `supabase/tests/db/t21_seo_reads.sql` | 37 checks (expect `ALL 37 CHECKS PASSED`) |
| `netlify/edge-functions/seo-inject.js`, `sitemap.js` (+ `tests/unit/seo-inject.test.js`) | add the tags to the page HTML; build sitemap.xml. Need Netlify variables `SITE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` (scope Functions) |
| `netlify.toml` | comment only: the edge functions register themselves |
| `scripts/check-launch.mjs` (+ `tests/unit/check-launch.test.js`) | `npm run check:launch`: fails while demo data, TEMPLATE text, placeholder pages, components-test.html or missing brand files remain; also checks noindex on public pages, robots.txt, placeholders left in dist |
| `scripts/audit-headers.mjs` (+ `tests/unit/audit-headers.test.js`) | `npm run check:headers`: text audit of `dist/_headers` (CSP, nosniff, referrer, permissions, admin rule) |
| `package.json` | new scripts `check:launch`, `check:headers` |
| `supabase/tests/db/t22_rate_limits.sql` | 38 checks on `edge_rate_limit()` (limits like coupon, guest order lookup, contact; isolation; old windows; bad input; who may run it) |
| `playwright.config.js` | Chrome only, one test at a time, `tests/e2e/*.spec.js`; dev server or `E2E_BASE_URL` |
| `tests/e2e/purchase.spec.js`, `return.spec.js` | purchase (Cash on Delivery) and return paths; skip unless `E2E_ALLOW_ORDERS=yes` and their variables are set |
| `tests/e2e/a11y.spec.js` | axe on 11 public pages (+ product); fails on serious/critical only; needs `@axe-core/playwright` (installed by owner) |
| `README.md`, `docs/BACKUP_RESTORE.md`, `docs/MIGRATION_GUIDE.md`, `docs/LAUNCH_CHECKLIST.md` | setup and troubleshooting, backup and restore, provider-switch file map, launch checklist with the honest list of unverified items |

Not covered by any file: Lighthouse scores, the keyboard and screen-reader pass, the CSP check in a real browser, a load test, the password-reset limit (Supabase Auth's own). These are owner tasks recorded in `docs/LAUNCH_CHECKLIST.md`. Vitest only includes `tests/unit` and `tests/contract` (vite.config.js), so the e2e specs do not run under `npm test`.
