<!-- @path: DECISIONS_LOG.md -->
# DECISIONS LOG

Every decision that is not already fixed by `projectsf_v2.txt`, and every change to a decision
that is, is recorded here. Newest entries go at the bottom of each section.

Status words: **Adopted** (used exactly as written), **Adopted + note** (used as written, with a
risk or detail you should know), **Changed** (not used as written; reason given).

---

## 1. Review of PART 1 (D01 to D35), done in Phase 0

**Result: all 35 decisions are adopted. None was impossible or unsafe, so none was changed.**
Four carry a note you should read (D12, D23, D24, D31). Nothing else needed attention.

| ID  | Topic | Status | Note |
|-----|-------|--------|------|
| D01 | Build tooling | Adopted | Vite multi-page, vanilla JS. Tested on Node 22. `engines` allows Node 20.19+ or 22.12+ (Vite 8 requires it). `.nvmrc` says 22. Netlify is set to Node 22. |
| D02 | Allowed dependencies | Adopted + note | Three extra dev packages were needed. See section 2, entry P0-02. |
| D03 | URL scheme | Adopted | `routes.config.js` is the single source. It drives the dev rewrites, the generated `_redirects`, and the browser router. |
| D04 | Product model | Adopted | Data model work starts in Phase 1. |
| D05 | Money and time | Adopted | Integer paise only. Times stored in UTC, shown in Asia/Kolkata. Implemented in `money.js` and `format.js`. |
| D06 | Region and shipping scope | Adopted | PIN validation (6 digits, first digit 1-9) is in `validate.js`. |
| D07 | Tax | Adopted | Tax rules are server-side (quote_cart, Phase 1). Have your accountant confirm GST settings before launch. |
| D08 | Payments | Adopted | Razorpay. Origins are in the generated Content-Security-Policy (unverified, see P0-15). |
| D09 | Pricing precedence | Adopted | Server-side only. No pricing rule exists in JavaScript. |
| D10 | Stock reservation | Adopted | Phase 1. |
| D11 | Guests, merges, buy now | Adopted | Phase 4. |
| D12 | Authentication | Adopted + note | The default Supabase mailer is for testing only; plan custom SMTP in Phase 1. Password rules in `validate.js` (min 8) must match the Supabase Auth setting in Phase 1. The admin login may also need CAPTCHA (see P0-18). |
| D13 | Roles and permissions | Adopted | Phase 1 and 7. |
| D14 | Content format and editor | Adopted | `setSafeHTML()` with a strict DOMPurify allowlist exists and is tested. |
| D15 | Taxonomy and merchandising | Adopted | Phase 1 and 3. |
| D16 | Reviews | Adopted | Phase 6. |
| D17 | Returns and refunds | Adopted | Phase 6. |
| D18 | Size guide and FAQs | Adopted | Phase 6. |
| D19 | Images | Adopted | Phase 8. |
| D20 | Email | Adopted | Phase 1+. The provider is still your choice (see Part 0.5 list in the brief). |
| D21 | Shipping provider | Adopted | Phase 5+. |
| D22 | Scheduling | Adopted | Phase 1 (pg_cron for reservation expiry). |
| D23 | Environments and demo data | Adopted + note | **Three Supabase projects (dev, staging, production).** As of October 2026 the Supabase free plan allows only 2 active projects per organization and pauses inactive free projects after about a week. So you will need either: dev and staging on the free plan with production in a separate paid organization, or one paid organization holding all three (extra projects are billed). Verify current limits at supabase.com/pricing before Phase 1. This is a cost note, not a change. |
| D24 | Analytics and tracking | Adopted + note | No analytics are installed. `.env.example` has an optional `VITE_SENTRY_DSN` (from the brief). Sentry is a third party, so it stays OFF (value `OPTIONAL`) until you decide to use it, and you may then need a privacy-policy line. Nothing in Phase 0 sends data anywhere. |
| D25 | Server code | Adopted | Phase 1. Client validation is a convenience layer only (stated in `validate.js`). |
| D26 | Search | Adopted | Phase 1 and 3. |
| D27 | Navbar | Adopted | Phase 2. The header area already reserves its height (`.l-header`) so the page will not jump. |
| D28 | Category filters | Adopted | Phase 3. `setQuery()` supports repeated parameters (`?size=M&size=L`). |
| D29 | Content pages | Adopted | Phase 6. |
| D30 | Accessibility target | Adopted | WCAG 2.2 AA. Skip link, focus ring, live region and focus helpers exist. |
| D31 | Admin hosting | Adopted + note | Admin is under `/admin` on the same site address. Same-origin means the storefront and admin share browser storage, so a script-injection bug on the storefront would be more dangerous than with a separate subdomain. The brief already mitigates this (strict Content-Security-Policy, mandatory MFA, server-side authorization), and Phase 0 adds a stricter admin CSP and a lint ban on `innerHTML`. Revisit moving admin to `admin.<your-domain>` before launch. |
| D32 | Charts | Adopted | Chart.js is NOT installed yet (admin only, Phase 8). |
| D33 | Pagination | Adopted | Phase 3. |
| D34 | Account deletion | Adopted | Phase 6. |
| D35 | Optimistic locking | Adopted | `CONFLICT_VERSION` error code already exists. |

---

## 2. Decisions made during Phase 0

Format: **ID, decision, reason.** "Deviation" means it differs from the literal wording of the brief.

**P0-01. How the project was delivered.** I had no access to your own folder (plain chat with a private
workspace), so I built the project in my workspace, ran every check there, and packaged it as a zip containing
the git repository. *Reason:* the only way to give you real, tested files.

**P0-02. Extra dev dependencies (D02 requires a written justification).**
- `@eslint/js`: ESLint's official "recommended rules" set. ESLint cannot load its standard rules without it.
- `globals`: the standard list of browser and Node global names, so ESLint does not report `window` or `process` as undefined.
- `jsdom`: a fake browser used only by the unit tests, so code that touches the page (dom.js, router.js, a11y.js) can be tested without a real browser.
- `@playwright/test` (already allowed under "Playwright") was installed; its browser could not be downloaded here (see P0-14).
- Font packages (`@fontsource/inter`, `@fontsource/cormorant-garamond`) were used once, in a temporary folder outside the project, only to obtain the woff2 files. They are NOT dependencies.
- `@supabase/supabase-js` was NOT installed in Phase 0 because nothing uses it yet. It is added in the phase that writes the adapter. `dompurify` WAS installed because `src/core/dom.js` needs it now.

**P0-03. `tokens.css` is a byte-for-byte copy of PART 2.3** (lines 349-448 of the brief, checked with `cmp`).
Prettier lowercases hex colors, which silently changed the file during my first format run, so `src/styles/tokens.css` is now listed in `.prettierignore`.

**P0-04. Cascade layers.** `main.css` declares `@layer reset, tokens, base, layout, components, pages, utilities;` and imports `tokens.css` with `@import url('./tokens.css') layer(tokens);`. This puts the unchanged file into the `tokens` layer without editing it. Verified in both the dev server output and the built CSS.

**P0-05. Added `src/styles/fonts.css`** (not in the PART 3.1 file list) to hold the `@font-face` rules. Reason: PART 2.2 requires self-hosted fonts and said to "update the @font-face rules" but names no file.

**P0-06. Fonts and the rupee sign.** Inter is shipped as `latin` plus `latin-ext` files per weight (400, 500, 600). I checked the font files directly: only the `latin-ext` file contains the rupee glyph (U+20B9). Cormorant Garamond (500, 700, latin only) has NO rupee glyph, so **never use `--font-display` for prices.** Total font size is about 248 KB, and `latin-ext` only downloads when a page needs it. Licenses (SIL OFL 1.1) are in `public/fonts/`.

**P0-07. Placeholder pages (deviation from "no real pages").** I created one tiny placeholder HTML page for each template in PART 3.2 (20 storefront pages plus `admin/index.html`). Each shows only the page name, the phase that will build it, and which clean-URL route matched. *Reason:* the clean-URL system cannot be tested (and the ACCEPT check cannot pass) unless every route points at a real file. They carry `noindex`, are marked `PLACEHOLDER` in a comment, and a test fails if a route has no template file. They share one script, `src/pages/placeholder.js`, which is deleted when the last placeholder is replaced. Each later phase replaces its own file.

**P0-08. Deviation: `_headers` and `_redirects` are generated into `dist/`, not committed in `public/`.** PART 3.1 says "public/_headers (generated)". Generating them during `npm run build` means no generated file sits in the source tree to go out of date. Netlify reads them from the published folder, so the result is the same.

**P0-09. Deviation: HTML uses `%THEME_COLOR%` and `%SITE_URL%` placeholders instead of raw values.** The `theme-color` meta tag needs a color, but PART 2.1 forbids hex outside `tokens.css`. A small Vite plugin fills `%THEME_COLOR%` from `--color-bg` in `tokens.css` and `%SITE_URL%` from `VITE_SITE_URL` (dev falls back to `http://localhost:5173`; a production build with no value uses the visible text `https://YOUR_WEBSITE_URL` and prints a warning).

**P0-10. CAPTCHA provider: Cloudflare Turnstile** (brief allowed "Turnstile or hCaptcha"). Reason: free, accessible, and its origins are already in the generated CSP. Change here and in `scripts/hosting.mjs` if you prefer hCaptcha.

**P0-11. Password policy (client side):** at least 8 characters, at most 72 bytes, at least one letter and one number, not a very common password. 72 bytes because the hashing used by Supabase Auth cannot use more. **Phase 1 must set the same minimum in Supabase Auth settings.**

**P0-12. Order numbers.** PART 3.10 asks `format.js` for "order numbers" but gives no format. The database will create them in Phase 1; `formatOrderNumber()` only trims and upper-cases, and accepts 3-32 letters/digits/hyphens. Update it if the Phase 1 format differs.

**P0-13. Files from PART 3.10 not created yet.** `src/core/bootstrap.js` (needs the auth and cart services) and `src/core/status-labels.js`. They need Phase 2 code. One open question to settle then: the brief's customer labels for return statuses list five labels, but the machine has more states (`item_received`, `refund_processing`, `closed`), so a mapping for those must be chosen.

**P0-14. Real-browser tests could not run here.** `tests/e2e/shell.spec.js` is written and configured, but the Playwright browser download host is blocked in my workspace (checked: the install failed with a download error). They must be run on your computer (see PROGRESS.md).

**P0-15. Razorpay origins in the CSP are not verified.** I used `checkout.razorpay.com` (script), `api.razorpay.com` (frame and connect) and `lumberjack.razorpay.com` (connect). These come from memory, not from a live checkout. The brief already requires verifying with checkout open in a real browser (Phase 5/9). I deliberately did not set a `payment` Permissions-Policy value until that is tested.

**P0-16. Netlify header merging is unverified.** Search results disagreed on whether a more specific `/admin/*` rule replaces or merges with `/*`. The generated admin block repeats every header, so the result is strict either way. After your first deploy run `curl -I https://YOUR-SITE/admin/index.html` and read the Content-Security-Policy.

**P0-17. Dev and preview servers return a real 404 status** for unknown paths, like Netlify, so you see the same behavior locally.

**P0-18. Admin CSP has no CAPTCHA origin.** D12 lists CAPTCHA on login. If the admin login needs it, add the Turnstile origins to the admin block in `scripts/hosting.mjs` in Phase 7.

**P0-19. No real brand assets exist.** `public/favicon.svg` is a plain placeholder (white "SF" on near-black). The pages reference `/brand/og-default.jpg`, which does not exist yet; only social-media crawlers request it.

**P0-20. Contrast check design.** The 9 required pairs from PART 2.5 fail the script (exit code 1) if below minimum. I also added 8 advisory pairs (combinations the shell really uses, such as muted text on the alternate surface). They are reported but do not fail the script. The hero-photo pair cannot be computed from tokens, so the script prints how bright the photo may be (about 186/255 grey with the 40% scrim) and marks it as a manual check.

**P0-21. ESLint scope for the Supabase rule.** PART 0.4 says the SDK may be imported in `src/adapters/backend/` and `src/adapters/storage/`; PART 3.1 mentions only `adapters/backend/supabase/`. I allowed both folders, because storage has a Supabase implementation. Dynamic `import()` and CDN imports of Supabase are blocked too.

**P0-22. Extra lint rules beyond the brief.** (a) `innerHTML`, `outerHTML`, `insertAdjacentHTML` and `document.write` are errors (PART 3.7 forbids raw HTML injection; use `h()` or `setSafeHTML()`). (b) The token lint also flags color names (`white`, `red`, ...) and raw pixel sizes other than 0, 1px and 2px outside `tokens.css`; media-query widths are allowed. Use `rem` or a `--space-*` variable instead.

**P0-23. `setSafeHTML` fixes found by testing.** Two bugs were found and fixed by my own tests: `data:` image URLs were allowed through, and harmless attributes (`target`, `width`, `loading`, `colspan`) were stripped. Both now behave correctly and are covered by tests.

**P0-24. Git identity.** The first commit uses a placeholder author (`Smart Fashion Scaffold <noreply@example.invalid>`) because I do not know your name or email. PROGRESS.md shows the one command that sets your own identity and rewrites that commit.

**P0-25. `npm audit` reports 5 moderate findings in development tools (open, accepted for now).**
My first audit (right after installing) reported 0. A clean `npm ci` later in the same session reported 5 moderate findings, all caused by one newly published advisory about `minimatch` (a denial-of-service weakness in glob matching) used inside ESLint's configuration loader. `npm audit --omit=dev` reports **0 vulnerabilities**, so nothing that ships to customers is affected. The "fix" npm offers (`npm audit fix --force`) installs ESLint 4.0.0, a very old major version that would break this project, so it was NOT applied. Risk is limited to a developer machine running ESLint on this repository's own trusted files. **Action:** re-run `npm audit` at the start of Phase 9 and whenever ESLint publishes an update (`npm update eslint @eslint/js`).


---

## 3. Decisions made during Phase 1, steps 1-2 (tables and security rules)

**P1-01. Not executed against a database.** No Postgres and no network were available in my workspace. The 16 SQL files were
read back and checked only by crude means (matching brackets, END OF FILE markers) and by `scripts/check-rls-coverage.mjs`, which
reads the SQL text. **No SQL has been run.** Real verification = `supabase db reset` on your computer (see PROGRESS.md).

**P1-02. Text + CHECK instead of Postgres enums** for every status/type column. Reason: changing a CHECK in a later migration is
simple and re-runnable; changing an enum is awkward. Same protection against bad values.

**P1-03. One role per staff member** (`staff_members.role_id`). D13 says six fixed roles; nothing asks for several at once.

**P1-04. Staff permissions need a verified second factor.** `has_permission()` returns true only when the session's JWT claim `aal`
is `aal2`. Reason: D12 makes TOTP mandatory for staff. Consequence: a staff user who has not set up TOTP signs in but sees no admin
data. Staff can still read their own `staff_members` row so the app can show "set up your second factor".

**P1-05. Scope note: security helpers were written now.** RLS cannot exist without `has_permission()` and `is_staff()`, so those two
functions (and the small trigger helpers in file 001) are in steps 1-2. Everything else listed in Phase 1 step 3 is still to do.
The roles, permissions, permission matrix and four technical settings are reference data inserted by the migration (not demo data).
Settings seeded: `return_window_days`=7, `new_arrivals_days`=30 (both are brief defaults; the new-arrivals 30 is my choice, change in admin),
`stock_reservation_minutes`=30, `cod_needs_staff_confirmation`=false. **No business values were invented** (free-shipping threshold,
COD charge, GST rates): until you set them, quote_cart must report "setup required".

**P1-06. Pricing columns.** `products.base_price_minor` + `sale_price_minor/sale_start/sale_end` (sale must be lower than base; a sale
needs a complete window). `product_variants.price_override_minor` is stored as "optional price override" (D04); exactly how it combines
with a sale is decided inside quote_cart (step 3), which I will record then. `tax_classes` also has an optional price slab
(`price_threshold_minor` + `rate_above_threshold_bp`) because apparel GST can depend on the price; **confirm with your accountant**.
A product can be published only if it has a tax class.

**P1-07. Tables added beyond the PART 3.5 list.** `product_categories` (needed for product-to-category links), `order_status_transitions`
(the allowed-transition table PART 3.3 asks for, filled with the 12 rows). Nothing else.

**P1-08. Numbers.** `orders.order_number` and `support_requests.ticket_number` are NOT NULL with no default; `orders.invoice_number` is
nullable. Step 3 adds sequence-based defaults/functions. The order number format is upper-case letters, digits and hyphens, 3-32 long.

**P1-09. Deviation: append-only tables have `created_at` only** (`audit_log`, `order_events`, `inventory_movements`). PART 3.5 says
created_at/updated_at on every table, but an `updated_at` on a table that can never change is meaningless.

**P1-10. Browser cannot write orders, payments, refunds, returns, stock, reviews or tickets.** No insert/update policy and no
write grant exist for them; the checker script enforces this. Step 3/4 must provide server functions for: create order, create/progress
return, submit/edit review (with eligibility), create support ticket and customer reply, stock changes, mark-order-viewed.
A return/support request must exist before files are uploaded (storage policy checks it).

**P1-11. Exact stock is hidden from visitors.** `inventory` is staff-read only. The storefront's "in stock / low stock" flag will come
from a SECURITY DEFINER function or view in step 3.

**P1-12. Coupons and shipping tables are not public.** Listing coupons would let anyone harvest codes. Delivery estimates and PIN checks
go through quote_cart / a function.

**P1-13. Least-privilege grants.** `016_grants` revokes everything from `anon` and `authenticated`, then grants only what the policies use,
and also revokes default privileges so new tables start closed. Consequence for every later migration: add a GRANT and a policy.
`orders.guest_access_token_hash` is hidden from the browser by a column-limited grant, so `select *` on orders fails: name the columns.
Columns like `is_demo` are writable on tables a customer owns (harmless: it only affects their own rows' report flag).

**P1-14. Storage.** Buckets: product-images and content-images (public, 2 MB and 3 MB), avatars (private, 1 MB), return-evidence and
support-files (private, 5 MB). Allowed types: WebP/JPEG/PNG (support-files also PDF). **SVG is not allowed in any bucket.** Customers can add
return/support files only under `<their id>/<their request id>/`, cannot replace or delete them, and staff read by permission.
Public buckets have no visitor SELECT policy because public URLs need none. The brief's size numbers were not specified; these are my choices.

**P1-15. Content details.** Product text is `description_md` (Markdown, D14). Homepage section `type` is only pattern-checked
(lowercase letters/digits/underscore) because the section list in PART 5 was not read in this step; the exact types and their config
schemas are fixed when the homepage is built. All `link_url` columns allow only `/path` or `https://` (blocks `javascript:`).
Coupon eligibility in v1 is by flags only (`excludes_discounted_items`, `first_order_only`, min order, limits); per-category or per-product
coupons are not modelled.

**P1-16. Known gaps by design.** (a) There is no trigger yet that creates a `profiles` row when someone signs up (step 3); carts and
wishlists need that row. (b) Order events cannot be deleted, so an order can never be deleted; demo seeds (step 5) must not create orders.
(c) Search is groundwork only (a text index on product name/short description).

**P1-17. Unverified assumptions (check on first run).** (a) Supabase's migration runner can create policies on `storage.objects`
(it normally can). (b) `ALTER DEFAULT PRIVILEGES` revokes only apply to objects created by the role that runs migrations (`postgres`).
(c) `auth.jwt()` carries the `aal` claim in your project (it does in current Supabase Auth).

**P1-18. Added `scripts/check-rls-coverage.mjs`; `package.json` was NOT changed** (rule: only add files). To get an npm shortcut, add
`"check:rls": "node scripts/check-rls-coverage.mjs"` to the `scripts` section yourself (optional).


---

## 4. Decisions made during Phase 1 step 3, part A (quote_cart and stock functions)

**P1-19. Not run by me.** No database in my workspace. I checked only that every IF/LOOP/bracket is balanced and every file ends with its
marker. `supabase/tests/manual/part_a_smoke_check.sql` (29 checks) is for you to run; it is NOT the full test suite (Phase 1 step 6).
Treat the functions as unverified until it prints "ALL 29 CHECKS PASSED".

**P1-20. Prerequisite added: a small rate-limit helper** (file 001). quote_cart is callable by visitors, and a coupon check lets a visitor
guess codes. 20 checks per 10 minutes per user/IP (my numbers; change in the migration). It writes to `rate_limits`, so call quote_cart with POST.
Old `rate_limits` rows are not cleaned up yet (add to the cleanup job in part B).

**P1-21. Price rule (please confirm).** The brief says "sale price in its window, else base price, plus any variant price override".
I read "override" as the variant's own price: when a variant has `price_override_minor` it is the price and no product sale applies to that
variant (`compare_at_minor` is null). Otherwise: sale price inside `sale_start <= now() < sale_end`, else base price.

**P1-22. Unavailable and out-of-stock lines.** A variant that is inactive, deleted, in a draft/archived/unpublished product, or not found is
`unavailable`: listed with empty name (so hidden products are not revealed), price 0, left out of all totals. Out-of-stock and insufficient-stock
lines are still priced and counted; checkout must refuse any line with issues. Availability = `on_hand - reserved`. A reservation that timed out but
has not been released yet (the expiry job is part B) still counts as reserved.

**P1-23. Coupon rules.** Checked in this order: unknown/inactive (COUPON_INVALID), not started, expired, total limit, per-user limit
(signed-in only), first-order-only, no eligible lines, minimum order. Minimum order is measured on the ELIGIBLE lines (after removing already-discounted
items if the coupon excludes them). Percent discounts round down. A zero discount counts as COUPON_NOT_ELIGIBLE. For guests: a first-order-only coupon
is refused (cannot be checked); per-user limits are enforced later by create_order_tx using the guest's email (part B). Redemptions count when `pending`
or `redeemed`. Added error code RATE_LIMITED (not in the PART 3.4 list).

**P1-24. Discount sharing.** Each eligible line gets `floor(discount x line value / eligible value)`; the leftover paise go to the largest eligible
line (never more than that line's own value, spilling to the next largest). Line discounts always add up exactly to the coupon discount.

**P1-25. Tax (please confirm with your accountant).** Tax is extracted from the amount paid per line (after the coupon):
`tax = round-half-up(paid x rate / (10000 + rate))`, rounded per line, rates in basis points. The price slab (e.g. 5% up to a price, 12% above) is chosen by the
line's UNIT price before the coupon. **Shipping and COD charges are not taxed here.** CGST+SGST vs IGST needs the setting `seller_state` and the customer's
state from the PIN table; without them the split is left blank and `seller_state_not_set` is reported.

**P1-26. Shipping and COD.** A PIN code is needed for a delivery quote (`pincode_required` otherwise). The PIN must be active and in an active zone, and the zone must
have an active rate for the chosen method. The free-shipping threshold is the rate's `free_above_minor`, compared to goods after the coupon. COD needs the PIN's
`cod_available` and the setting `cod_charge_minor`. Until you set `cod_charge_minor`, `seller_state`, tax classes, shipping zones/rates and PIN codes, quotes
carry `setup_issues` and checkout must refuse. **You must supply these business values; there is no admin screen for them until Phase 8, so enter them
through the Table Editor or a SQL script when we reach checkout testing.**

**P1-27. Who is "trusted".** quote_cart treats a caller as trusted only if the JWT role is `service_role`, or if there is no JWT and the database
session user is `postgres`/`supabase_admin` (the SQL Editor). Everyone else is a browser caller: `customer_id` is ignored, `auth.uid()` is used and the
coupon limit applies. Extra fields were added to the Quote (see CONTRACTS 6c); they are additive.

**P1-28. Stock function behaviour.** `reserve_stock` works on orders in pending_payment, awaiting_confirmation or expired (the late-payment re-reserve of D10);
it is all-or-nothing, locks in variant_id order, and re-uses the existing reservation row (one row per order+variant). `release_stock` changes only
`reserved` (no ledger row, because `on_hand` does not change). `convert_stock` lowers `on_hand` and `reserved`, writes one `inventory_movements` row
(reason `sale`, negative) per variant, refuses cancelled orders, and raises RESERVATION_EXPIRED if nothing is active. Default hold time: setting
`stock_reservation_minutes` (30 if missing or out of range 1-1440). Restock on return is NOT here (it is its own function, with the "never credited twice" index).

**P1-29. Run order.** Migrations 17, 18, 19 run after 16, one at a time, in the SQL Editor. Each ends with an explicit REVOKE/GRANT because Supabase grants
EXECUTE on new functions to everyone by default.


---

## 5. Decisions made during Phase 1 step 3, part B (orders, numbers, triggers, expiry)

**P1-30. What was actually run.** This time I installed PostgreSQL 16 in my workspace and ran the new SQL there (twice, to prove it is re-runnable),
and the 64-check smoke check passed. It is NOT Supabase: I used my own stand-ins for Supabase's `auth` schema and roles, and for three files I did
not have (`000100_foundation` helpers, `001700_rate_limit_helper`, `000500_commerce_config`; the last rebuilt from the columns `quote_cart` reads).
Still unproven: pg_cron on Supabase, the `auth.users` trigger, the grants for `service_role`, and the smoke check's inserts into the real
`shipping_zones/shipping_rates/serviceable_pincodes/coupons` tables (they insert only columns that exist; a missing required column would show as an error).

**P1-31. Confirmed by default:** P1-20 (20 coupon checks / 10 min), P1-21 (override price replaces sale) and P1-25 (shipping/COD not taxed). You did not
object, so they stand. Still worth confirming P1-25 with your accountant.

**P1-32. Numbers.** Order `SF-100001...`, ticket `TK-100001...` (sequences, gaps possible). The `SF` prefix is my assumption for "Smart Fashion": change it in
migration 002000 before launch if you want another. Invoice `SF/2026-27/000001`: its own counter per Indian financial year (restarts 1 April), bumped inside the
caller's transaction so a rolled-back transaction does not burn a number (GST wants no gaps). **The invoice is issued when the order moves to `shipped`**
(my choice: the supply happens then, and a cancelled order never needs an invoice). Confirm with your accountant. Order numbers are guessable in sequence;
guest access therefore always needs the access token or email check (step 4), never the number alone.

**P1-33. Audit.** One generic trigger on 17 tables. Only a hand-picked list of safe fields per table is stored; for updates only fields that changed; an update
that changes nothing on the list writes no row. `settings_private` logs the key and version but never the value. `inventory` logs only the low-stock threshold
(quantities are explained by `inventory_movements`). Orders hold emails, phones and addresses: those fields are NOT in the list. Actor: `auth.uid()`, else the
transaction setting `app.actor_id` (set by `transition_order`), plus the staff role if the actor is staff.

**P1-34. Reviews.** Eligible = a delivered order of this customer that contains the product, and no review yet for that product (the table already enforces one
per product per customer). `check_review_eligibility` returns the order item to store. Hidden/rejected reviews still block a second review (the unique key).
The rating cache counts approved reviews only.

**P1-35. transition_order.** Actors: customer / staff / system / webhook; the Edge Function decides and, for staff, checks the permission first (this function runs as
service_role and cannot see the staff JWT). Moving to `confirmed` converts the stock inside the same transaction. Cancelling after confirmation puts the stock back with
an `inventory_movements` row (reason `adjustment`) because no cancel-specific reason exists in the table's CHECK. A staff member's reason is stored in a separate
staff-only event so the customer never sees it. A customer cancelling a packed order records a request and flags the order; staff then cancel it themselves.
The refund for a paid cancelled order is NOT created here (flagged `requires_attention`; the refund Edge Function does it).

**P1-36. create_order_tx.** Refuses while the owner's setup is incomplete (CONFIG_MISSING) and refuses totals of 0. `p_expected_total_minor` is how the Edge Function passes the
total the customer saw (PRICE_CHANGED). Guests: the per-person coupon limit is checked by email here (quote_cart cannot); first-order-only coupons stay unavailable to guests.
COD waiting for staff is held `cod_confirmation_hours` (72 if not set); if staff do not confirm in time the order is cancelled and stock released. COD confirmation sells stock
at once. Online payment rows, Razorpay calls, emails and admin notifications belong to the Edge Functions (step 4). The tax rate stored on each item repeats the price-slab rule of
quote_cart (rate choice only); if the slab rule ever changes, change both.

**P1-37. Expiry.** `release_expired_reservations()` is both the cron job (every 5 minutes) and the lazy release (Edge Functions call it at the start of checkout).
Unpaid online orders -> `expired`; COD awaiting staff -> `cancelled`; a reservation on an already-closed order is just released; an order that is already PAID is never expired:
it is flagged `requires_attention`. The pg_cron block is guarded: if the extension is not enabled the migration still succeeds and prints a notice. **You must enable pg_cron**
(Dashboard, Database, Extensions) and re-run that block, or unpaid orders expire only when someone checks out. Old `rate_limits` rows are deleted daily (P1-20 follow-up).

**P1-38. Error codes.** `RESERVATION_EXPIRED` still has no PART 3.7 equivalent; mapping is decided with the Edge Functions (step 4). `PRICE_CHANGED` and `CONFIG_MISSING` are in the PART 3.7 list.

**P1-39. Not done on purpose.** Return-restock function (own function with the "never twice" index, belongs with the returns flow), support-ticket and review INSERT functions
(step 4 Edge Functions), customer-visible stock flag function (P1-11; step 4), notifications and emails.


---

## 6. Decisions made during Phase 1 step 4 (Edge Functions), batches 1-2 (shared code). More are added as batches 3-4 finish.

**P1-40. Error mapping (settles P1-38).** `RESERVATION_EXPIRED` from the database becomes `OUT_OF_STOCK` with `details.reason = "reservation_expired"`; `SETUP_REQUIRED` becomes `CONFIG_MISSING`.
Raw database text never reaches the browser: only plain short sentences after `VALIDATION_FAILED`, `FORBIDDEN` or `NOT_FOUND` are passed on. See `_shared/errors.ts`.

**P1-41. One place for the Supabase library and for secrets.** Only `_shared/deps.ts` imports Supabase (pinned 2.45.4). Only `_shared/env.ts` reads secrets; a missing or placeholder secret
(`YOUR_...`, `SET_ONLY...`) gives `CONFIG_MISSING` and the log names the secret, never its value. The service-role key is used only by `adminClient()` in `_shared/clients.ts`, after the caller was checked.

**P1-42. Rate limiting fails closed.** `enforceRateLimit()` calls `edge_rate_limit` (fixed time windows). The database only sees a SHA-256 hash of the caller (IP, email), optionally salted with the secret `RATE_LIMIT_SALT`.
If the counter itself errors, the request is refused (safer than letting abuse through). Cost: if that function breaks, checkout and coupon checks stop until it is fixed.

**P1-43. CAPTCHA (Cloudflare Turnstile).** If `TURNSTILE_SECRET_KEY` is not set the check is skipped, the result says `checked: false` and the log prints a warning. Once the secret is set, a missing or wrong token is refused. Go-live rule: set the secret before launch (Phase 9).

**P1-44. Who may see an order.** The signed-in owner, or whoever holds the guest access token (the database keeps only its hash). Everyone else gets `NOT_FOUND`, never `FORBIDDEN`, so order numbers cannot be probed.
Customer order JSON names its columns; it never includes `guest_access_token_hash`, `internal_note`, or staff-only order events.

**P1-45. Razorpay.** The amount always comes from OUR stored order total, never from the browser. A retry re-uses the open Razorpay order if its amount still matches; after a failed attempt the retry makes a new Razorpay order.
Two simultaneous "start payment" calls may create two Razorpay orders; harmless (a second payment would be flagged as duplicate). A refund call with an idempotency header is included in `razorpay.ts` for the later refund function.
Razorpay error text is never shown to the customer (logged by status and code only).

**P1-46. When an online payment becomes "paid".** Only in `confirmCapturedPayment()`, after a verified signature and Razorpay's own report of a captured payment, and only if amount and currency equal our stored payment row.
* Amount mismatch: nothing is marked paid; the order is flagged `requires_attention`.
* Order still `pending_payment` but the stock hold ran out: try to hold the stock again (D10), then confirm; if that fails, flag `paid_but_stock_unavailable`.
* Order already `expired` or `cancelled` when the payment arrives: the payment is recorded, the order is flagged, stock is NOT re-reserved and no refund is made automatically. Reason: the allowed-transition table has no move out of those
  states, so staff must decide (refund, or reinstate). **Please confirm**; the alternative is a new migration adding a "reinstate" move.
* A second, different payment on an order that is already paid: flagged `duplicate_payment` (customer charged twice, refund needed).
* Everything can run twice (replays, double clicks) with the same result.

**P1-47. After-paid steps are NOT built yet.** `_shared/after-paid.ts` runs once when a payment is first confirmed, but its three steps (customer email, admin notification, clear the cart) wait for tables from migrations I have not seen (009 email_outbox / notifications, and the cart tables).
The hook logs exactly which steps ran and which are waiting; it never pretends an email was queued. Same reason files 029-031 (create-refund, send-email, email adapter) are WAITING.

**P1-48. Not verified.** I assume the `service_role` can read and write `orders`, `order_items`, `order_events`, `payments`, `payment_events`. If an Edge Function ever returns SERVER_ERROR and the log says "permission denied for table ...", a GRANT is missing (see supabase/functions/DEPLOY.md, check query).
Nothing in step 4 has been run yet: no Deno, no Supabase and no Razorpay account in my workspace. Real checks come from file 028 (unit tests, pure code only) and your Supabase/Razorpay test-mode run.

**P1-49. Batch 3 (the functions): what each one decides.**
* `create-order`: signed-in customers skip the guest CAPTCHA; guests need it (when configured). Limit: 10 orders per 10 minutes per user/IP. Expired stock holds are released first. If the order is made but Razorpay cannot start,
  the answer still contains the order plus `payment_error`; the browser must NOT treat that as paid and can call `start-payment`. A guest repeating the same `idempotency_key` gets the same order but NO new token (only its hash exists):
  use the token from the first answer, or `generate-order-token`.
* `start-payment` (added to the plan): retry on the same pending order; refused once the order is expired, cancelled or paid.
* `verify-payment`: owner or token holder only; checkout signature, then Razorpay's own report; only `captured` confirms. `authorized` or `created` answers `pending` and the webhook confirms later. Limit 30 per 10 minutes.
* `razorpay-webhook`: unsigned requests are refused and stored nowhere. Signed events are stored once (replays do nothing); an event that failed earlier is processed again on Razorpay's retry. Unknown Razorpay orders and amount mismatches
  answer 200 and are noted in `payment_events` (retrying cannot help; mismatches also flag the order); temporary errors answer with an error status so Razorpay retries. Refund events are ignored until `create-refund` exists.
* `lookup-guest-order` / `generate-order-token`: order number + email, CAPTCHA, two rate limits (10 per 15 minutes per IP; per order number 10 per hour for lookup, 5 per hour for tokens). Wrong order and wrong email give the same answer.
  Tokens are issued only for guest orders (no account); a new token replaces the old one; each issue writes an `audit_log` row. Staff with `orders.manage` skip the email proof.
* `admin-staff-actions`: needs `staff.manage` + second factor. `invite` sends the Supabase Auth invitation and then adds the person; if adding fails the invited account stays with no staff access (harmless). `add` needs an existing user id (no lookup by email).
* `validate-coupon`: 30 checks per 10 minutes per user/IP on top of quote_cart's own 20 per 10 minutes.

**P1-50. Batch 4 and batch 5 (the rest of step 4).** `csv.ts` / `csv-import-validate` check a product CSV and write nothing (one row per variant; prices in rupees turned into paise without floating point; text starting with `= + - @` is refused so an export cannot run as a spreadsheet formula; at most 2000 rows and 100 listed problems).
It looks only inside the file; checks against the database (existing SKUs, whether the category exists) happen in the admin Products commit step (Phase 8). `DEPLOY.md` lists the secrets and deploy commands. File 028 has 68 unit tests; `npm test` shows 185 passing in total (owner-reported).

**P1-51. Refunds (`create-refund`, migration 002900).** Needs `refunds.manage` + second factor. The money rules run in the database as one transaction: `refund_prepare` locks the order, refuses a refund above what is still refundable on the payment (refunds that are pending, processing or processed all count), refuses anything under 1 rupee,
and returns the existing refund for a repeated `idempotency_key` (never a second refund). Only a paid online (Razorpay) payment can be refunded; COD payments cannot. Leaving `amount_minor` out refunds everything still refundable.
* Razorpay answers `processed` -> the refund is `processed`, the order becomes `partially_refunded` or `refunded` (computed from money paid minus money refunded; refunding only a duplicate payment leaves the order `paid`), a linked return in `refund_processing` becomes `refunded`, and a `refund_processed` email is queued.
* Razorpay answers `pending` -> the refund stays `processing` and the Razorpay refund id is saved. **NOT BUILT: moving it to `processed` or `failed` when Razorpay reports it later.** `razorpay-webhook` still ignores refund events (P1-49) and I did not edit it. **Please confirm** that I may extend `razorpay-webhook` for `refund.processed` / `refund.failed`.
* Network problem while asking Razorpay: the outcome is unknown, so the refund stays `processing` with no Razorpay id; sending the same request again asks Razorpay again with the same idempotency header. If Razorpay refuses: the refund is `failed`, the order is flagged `requires_attention`, and a new refund needs a new `idempotency_key`.
* Razorpay reports a different amount than we asked: the refund id is saved, the order is flagged, the staff member gets an error.
* **Please confirm** with Razorpay's documentation that `X-Refund-Idempotency` makes a repeated request safe. I could not check it here.

**P1-52. Email (`send-email`, `_shared/email.ts`, migration 003000).** Emails are written to `email_outbox` by server code and sent by the worker `send-email`, which only accepts the header `x-worker-secret` (secret `EMAIL_WORKER_SECRET`); it is not for browsers or signed-in users.
Claiming is safe when two workers run at once (`for update skip locked`); a row stuck in `sending` for 10 minutes is retried; at most 5 attempts, waiting 5, 20, 45 and 80 minutes. A row becomes `sent` only after the provider accepted the message; if email is not configured nothing is claimed and the answer says `configured:false`.
Provider: I chose **Resend** as the first adapter because it needs only one HTTPS call (EMAIL_PROVIDER, EMAIL_API_KEY, EMAIL_FROM); adding another provider means adding one `case` in `sendEmail()`. **Please confirm** your provider. Seven templates exist (order_placed, payment_failed, order_shipped, order_delivered, return_update, refund_processed, support_reply);
the wording is plain and short, and every payload value is escaped. Logs and answers never contain email addresses or message text.

**P1-53. After-paid steps are STILL not wired.** The tables now exist (email_outbox, notifications, carts), but I did not edit `after-paid.ts` (existing file). Until you ask me to, a paid order sends no confirmation email, creates no admin notification and does not clear the cart. Only the refund email is queued.
Nothing queues `order_placed`, `payment_failed`, `order_shipped`, `order_delivered`, `return_update` or `support_reply` yet; the templates and the worker are ready for them.

**P1-54. Not verified.** The two new migrations (002900, 003000) were NOT run: there is no PostgreSQL in this workspace. The Edge Functions were type-checked with TypeScript against the existing shared files (with a stand-in for the Supabase library) but never run on Deno, and nothing was tested against Razorpay or an email provider.
Email rendering was run and its output looked right (Indian digit grouping, escaping, unknown template refused).

## 7. Decisions made during Phase 1, steps 5-6 (demo seed and database tests)

**P1-55. Tests build their own rows.** t02, t03 and t04 create their own test product, tax class, shipping zone and PIN code inside the script instead of relying on the demo seed, so they work on any dev project state and are undone by the closing error. They also set `seller_state`, `cod_charge_minor`, `stock_reservation_minutes` and `cod_needs_staff_confirmation` (all rolled back).
**P1-56. "ALL n CHECKS PASSED" is an error on purpose.** The SQL Editor keeps changes unless something fails, so each test ends by raising an error, like the Part A and Part B checks.
**P1-57. Customer checks are skipped, not faked.** Checks that need a signed-in customer use the oldest existing profile; if none exists they are skipped and counted in the result. Run them again after the first real sign-up.
**P1-58. The expiry test runs the real job.** `release_expired_reservations()` handles every expired order in the project, not only the test ones. This is rolled back too; result counts in the checks are written as "at least 1".
**P1-59. Not covered by SQL tests:** the TypeScript webhook (signature, retry status codes) and refunds. Webhook replay is checked at the database level only (the unique key that makes a replay change nothing).
**P1-60. Final status of steps 5-6 (owner-reported; I never ran anything myself, no database in my workspace).** t00, t01, t02, t03 and t04 all run and checked (t03: "ALL 49 CHECKS PASSED", t04: "ALL 41 CHECKS PASSED"). Demo seed 001-005 and `provision-owner.sql` run and checked. All migrations (including 002900 and 003000) run and checked. Two mistakes in my first version of t04 (a statement that could not see its own function's changes; a staff reason tested with a system actor) were test bugs, fixed, not database bugs. Still unrun: the Edge Functions (not deployed).


## Phase 2 decisions (application layers, written in session 2; nothing here has been run)

**P2-1. Naming.** Every adapter file exports a factory `createXRepository()`; only `adapters/backend/supabase/index.js` wires them into the registry (`initSupabaseBackend()`).
**P2-2. Two added files.** `supabase/migrations/20261031003100_storefront_availability.sql` (visitors cannot read `inventory`, and the effective price must come from SQL, so three read-only functions `storefront_pricing`, `storefront_variant_prices`, `get_availability` were added) and `src/adapters/backend/supabase/query.js` (shared helpers). `catalog.js` keeps its own private copies of the same helpers.
**P2-3. Product lists.** `listProducts` and `search` fetch at most 500 candidate products, get prices and in-stock from SQL, then filter, sort and page in the browser (page size 12). Fine for a small store; move to a SQL function if the catalogue passes a few hundred products. Category filter includes its child categories. Auto collections: `auto_sale` = products with an active sale, `auto_new` = newest 24.
**P2-4. Image URLs** are built inside the adapters. Product and order-item images come from `product-images`; category, collection, article and banner images are ASSUMED to be in `content-images` (constant `BUCKETS` in `query.js`; change it there if the admin uploads them elsewhere). Avatars are private: a one-hour signed link is made when the profile is read.
**P2-5. Catalog shapes.** Adapters return Markdown (`description_md`, `body_md`), never HTML; services render and sanitize. Products also carry `colors`, `size_guide`, richer `images` (`url`, `url_480`, `url_1600`, `width`, `height`, `alt`, `color_slug`) and `version`.
**P2-6. Content.** `getBanners(placement)` was added to ContentRepository (the contract list had no way to read banners). `getArticles` returns `{ items, page, pageCount, total }` (9 per page); `getNavigation` returns a tree. Every query asks for published rows explicitly, because signed-in staff can see drafts through their own RLS policies.
**P2-7. Profile.** `ProfileRepository.requestDeletion(reason)` was added (inserts an `account_deletion_requests` row).
**P2-8. Wishlist.** `list()` returns ids only; `wishlistService` gets the product cards from `catalog.getSummariesByIds` (added method). Adding an item twice is not an error.
**P2-9. Addresses.** The single `is_default` of CONTRACTS section 2 is kept equal to both `is_default_shipping` and `is_default_billing`. Removing is a soft delete. At most 20 addresses.
**P2-10. Customer write actions with no server function yet.** Cancel order, submit a return, submit or edit a review, send a support request, reply to a ticket. `transition_order` and the inserts are server-only and no Edge Function exposes them. These repository methods throw `SERVER_ERROR` ("... is not available yet", `details.pending = <name>`); they never pretend to succeed. Needed before Phase 6: Edge Functions `cancel-order`, `submit-return`, `submit-review`, `submit-support`, `reply-support`.
**P2-11. Guest order page by link token.** No Edge Function returns an order for an access token. Guests can look an order up with order number + checkout email + CAPTCHA (`lookup-guest-order`). `getForConfirmation(orderNumber, accessToken)` works for signed-in customers only; for a guest token it throws "not available yet". Needed in Phase 5: a `get-order-by-token` function.
**P2-12. SECURITY, please confirm.** The grant in migration 001600 lets a signed-in customer read EVERY `orders` column except `guest_access_token_hash`, including staff-only `internal_note`, `attention_reason` and `requires_attention`. `orders.js` never selects them, but anyone using the API directly could read them for their own orders. Fix (new migration, not written yet): re-grant SELECT on the customer-safe column list only.
**P2-13. Guest lookup answer.** `lookupGuest` returns the server's customer-safe order JSON unchanged; its exact fields live in `_shared/order-access.ts`, which I have not seen.
**P2-14. razorpay.js corrected** after reading the `start-payment` and `verify-payment` headers: added `createPayment(orderId, accessToken)` (calls start-payment) and `fromServerPayment()`; `verifyPayment` now sends the guest `access_token`. Guests would otherwise have received NOT_FOUND.
**P2-15. Not verified.** Only a JavaScript syntax check was run on these files. No browser, no Supabase and no database were available, so none of them has been executed.

**P2-16. Services (Batch 3, files 019-034), written, NOT run.** Services only call `getRepos().<name>`. For repositories whose code I did not have in this session (profile, catalog, content, wishlist, address, returns, review, support) I ASSUMED each method takes the same arguments as the service method, with `{ signal }` as the last argument, and that `catalog.getSummariesByIds(ids)` exists (P2-8). Check these when you run the app; a mismatch shows up as a wrong-argument error, not silently.
Other choices: status labels for payment states and "Refund processing" / "Closed" are not in the brief's list (written for plain wording; `src/core/status-labels.js`). `cartService.quote()` for an EMPTY cart returns a zero quote locally without calling the server (all zeros, `shipping.serviceable` false, reason `cart_empty`); every non-empty cart goes to `quote_cart`. `quote()` adds `price_changes` (variants whose price differs from the last quote this tab saw; remembered in session storage). Guest cart merge: server merge first, local copy removed only after it succeeds, then quantities are lowered to stock when the server reports it (best effort). Logging out clears the local cart and wishlist copy (D11). The cart is emptied only after the server says `paid` (online) or after the order exists (COD).
**P2-17. RESOLVED (session 3): `order.startPayment` was missing from the uploaded `orders.js`; added, checked against the header of `start-payment/index.ts` (answer `{ payment: { key_id, provider_order_id, amount_minor, currency, order_number } }`). Your saved `razorpay_1.js` already sends the guest access_token to start-payment and verify-payment, so it is the right version. `checkoutService.startPayment(orderId, accessToken)` calls `order.startPayment(orderId, accessToken, opts)`; `confirmPayment` calls `payment.verifyPayment(orderId, result, accessToken)`. NOTE: a failed payment is a PAYMENT_FAILED error from verify-payment, not a status (see razorpay_1.js header).
**P2-18. `bootstrap.js` imports `mountNavbar` and `mountFooter`** from `components/navbar.js` and `components/footer.js` (files 040-041, Batch 5; not written yet). Until then no page may import bootstrap.
**P2-21. Navbar (file 040), corrected in session 6 against the real files.** Verified from uploaded code: mount point is `[data-mount="navbar"]`; menu tree items are `{ id, label, link_url, open_in_new, children }`; services are named exports; `wishlistService.count()` exists; `bootstrap.js` already redraws the navbar on cart, wishlist and auth events, so the navbar does not listen to them. The header menu key `main` is set as a convention in P2-22 (no menu seed exists yet). A page with a hero marks it `data-nav-hero`; without it the navbar is always solid. Below 480px the bar hides wishlist and account icons (they stay in the menu drawer). Search opens a modal with a GET form to the `search` route (`?q=`); live suggestions and the announcement bar come in Phase 3.
**P2-22. Footer (file 041) and the menu and settings keys it relies on.** The migrations (checked in session 6) create the tables but insert NO menu rows and NO seller or social settings, so these keys are a project convention the owner must create (admin in Phase 8, or SQL before that). Menus (`navigation_menus.key`): `main` = header menu (navbar), `footer` = footer link columns (each top-level item is a column heading and needs a link because `link_url` is NOT NULL; its children are the links; top-level items without children go to a "More" column), `footer_legal` = flat list of policy links. Public settings (`settings_public`): `store_name`, `seller_legal_name`, `seller_address`, `seller_gstin`, `seller_support_email`, `seller_support_phone`, `seller_grievance_contact` (text values) and `social_links` (a JSON list of `{ "label", "url" }`, https only). The footer shows only what exists; with nothing configured it shows the brand name, the copyright line and no links. Policy page links must point to real `/pages/<slug>` content pages: slugs not confirmed. The footer name falls back to "Smart Fashion" (same as the navbar).

**P2-23. Components test page (files 054-055, session 8).** The copy built in an earlier chat never reached the project (it was not in the uploads), so it was rewritten from the uploaded components. Decisions: (1) NO entry in `routes.config.js`: the page is a real file at the project root (`/components-test.html`), served directly like the admin pages; it is `noindex` and must be deleted or blocked in Phase 9. If `npm run build` does not pick up a root HTML file automatically, nothing breaks in `npm run dev`, which is all the page is for. (2) `h()` drops `data:` and `blob:` addresses (dom.js `isSafeUrl`) and the CSP blocks them, so all sample pictures are the site's own `/favicon.svg`. (3) The sample products are made up inside the test page only; no hardcoded products exist in any real page. (4) Navbar and footer are loaded with dynamic `import()` inside try/catch, so the page still works when Supabase is not configured; their menu areas then show their own error state, which is something to check. (5) `main.css` now imports `pages/components-test.css` into the `pages` layer; the duplicate shell.css import and the commented utilities line from the earlier note are already gone in the uploaded copy.

## Phase 3 decisions (storefront browsing)

**P3-01. Hero (plan 002, session 9).** `hero.js` was verified from the upload (END OF FILE present). One fix: it now sets `data-nav-hero` as well as `data-hero`, because the navbar looks for `data-nav-hero` (P2-21). `hero.css` was not uploaded, so it was rewritten from scratch with tokens only; breakpoints 768px and 1024px match the `<source media>` values in `hero.js`. Heading font weight 600, flat 40% scrim (no gradient), heading left on desktop so the centred mannequin stays clear. Not yet seen in a browser; legibility on the real photograph is a visual check (photo no brighter than about 186/255 grey).

**P3-02. Home sections registry (005).** `src/components/home-sections.js` holds one entry per section type (hero, exploring, featured_collection, banner, new_arrivals) with a config check and a renderer. Services are passed in, not imported. A row with a bad config, or a section whose data fails to load, is skipped and reported (console warning), so one bad admin row cannot break the page. ASSUMED config field names (not checked against seed 005; adjust if the seed differs): hero (heading, subheading, cta_label, cta_url, images, image_alt), exploring (heading, limit), featured_collection (slug, heading, limit), banner (image_url, image_alt, heading, text, cta_label, cta_url), new_arrivals (heading, limit). Banner uses its own config only, not `getBanners`. Exploring reads `getArticles({})` (page 1, 9 items), orders with `orderArticles`, then caps: a featured article outside page 1 would be missed.

**P3-03. Home page (006, 007).** `home.js` wraps every section except the hero in `l-container l-home-block`; the hero is full width, so `index.html` no longer gives `<main>` the `l-container` class. `bootstrap.js` draws the navbar before the hero exists, so `home.js` calls `mountNavbar({ hero: true, ... })` again after drawing. ASSUMPTION: `hero: true` is what navbar.js expects (navbar.js was not uploaded); if the navbar stays solid over the hero, upload navbar.js. `index.html` keeps `noindex` until launch (Phase 9) so a development site is not indexed. Import paths assumed: `services/content-service.js` (named export `contentService`), `components/states.js`, `components/toast.js`.

**P3-04. Early stylesheet imports (035, added).** `main.css` imports hero, editorial-feed, announcement-bar and home CSS now so the home page is styled when checked. Plan item 033 still adds the rest later.

**Note on numbering.** P3-05 to P3-09 are not in the files I received; if they exist in your copy, keep them. The entries below are the ones listed in PLAN_P3 plus the new ones from this session.

**P3-10. Fit filter.** `products.fit` is matched exactly (`fit?: string[]`).
**P3-11. getFilterOptions scope.** Scoped to the category/collection, same 500-product cap as listing; price range in minor units.
**P3-12. URL prices.** `?min=` / `?max=` are whole rupees in the URL; the state holds minor units (x100).
**P3-13. ?page=N.** Means "show pages 1..N" (load more), so a shared link shows what the sender saw.
**P3-14. Memory adapter.** `productService.getFilterOptions` returns empty options if a repository lacks the method.
**P3-15. Storage adapter imports.** `supabase.js` storage adapter imports fixed (client/errors from `../backend/supabase/`).
**P3-16. Filter panel and quick add** use plain radio/checkbox groups built in the component (no dependency on the Phase 2 selector files).
**P3-17. Services as arguments.** Quick add and filter panel (and buy box) take their services/actions as arguments, so they hold no data code.
**P3-18. No filter counts** in the panel; only values that exist are shown.
**P3-19. Sidebar breakpoint** is 64em, shared by `filter-panel.js` and `listing.css`.
**P3-20. History.** In `listing.js`, filter/sort changes add a history entry; load more only rewrites `?page=` (replaceState).
**P3-21. listing.js** does not import `listing.css`; `main.css` imports it (033).
**P3-22. Search mode** has no sort and no filters (`productService.search` takes only `q` and `page`).
**P3-23. Collection aliases** `/new-arrivals`, `/sale`, `/trending`, `/featured` use the route name as the collection slug.
**P3-24. Product data ASSUMED (unchecked):** `product.size_guide`, `product.faqs` (array of `{ question, answer }`), `product.material/fabric/fit/care` (text).
**P3-25. Reviews ASSUMED (unchecked):** `reviewService.listForProduct(id, { page })` returns `{ items, page, pageCount }` (array also accepted); `canReview(id)` may reject, which counts as false. "Write a review" shows a "coming soon" toast; the form is Phase 6.
**P3-26. Shipping/returns text** comes from public settings keys `product_shipping_info_md` and `product_returns_info_md` (Markdown through `renderMarkdown`). Missing keys: the section is simply not drawn.
**P3-27. Buy Now** goes to `/checkout?buy_now=<variantId>:<qty>` and never changes the cart (D11). The checkout page that reads it is Phase 5.
**P3-28. product.css (028).** Layout from the class names in `product.js` and `product-gallery.js`: two columns from 56em (gallery 3fr, buy box 2fr, buy box sticky), thumbnails in a scrolling row, related grid 2/3/4 columns at 0/48em/64em. Tokens only; `.c-gallery__open { touch-action: pan-y }` as required by the gallery. Not seen in a browser: the sticky offset (`--space-8`) may need tuning against the real navbar height.
**P3-29. 404 page (032, 039 added).** Plain GET search form to `/search?q=`, top-level categories as links (max 8, left out if they fail to load), `noindex` kept on purpose. `404.html` no longer loads `placeholder.js`. If nothing else uses `placeholder.js` after the remaining placeholder pages are replaced, delete it.
**P3-30. main.css imports (033).** Added imports for the Phase 3 component and page CSS. The file names `listing-toolbar.css`, `filter-panel.css`, `quick-add.css`, `faq-accordion.css`, `reviews-section.css`, `listing.css`, `articles.css` follow the naming pattern and were NOT checked against your folder. If Vite reports a missing file, delete that line.
**P3-31. Articles, article card and share links (029-031, 038).** Written in an earlier chat; I have not seen them, so their END OF FILE markers and behaviour are unchecked (owner-reported).
**P3-32. Open risk.** Some component CSS files declare `@layer` inside themselves and their JS also imports them. `main.css` imports them again with `layer(components)`. If the cascade order looks wrong anywhere (a component losing to a page style), tell me and I will remove the duplicate import lines.



## Phase 4 decisions (authentication, cart and wishlist)
**P4-01. Withdrawn files.** `auth-redirect.js` and its test (001, 002) were not needed: `router.js` already has `safeNextPath` and `buildLoginUrl`. If you saved them, delete them.
**P4-02. No `routes.config.js` change (010).** The login, signup, forgot-password, reset-password, auth-callback, cart and wishlist routes already existed.
**P4-03. One auth template.** `auth.html` serves /login, /signup and /forgot-password.
**P4-04. CAPTCHA.** Turnstile loads only when a site key is set. With no key there is no widget and no fake token; the server decides.
**P4-05. CSS imports.** Every Phase 4 CSS file is imported by its own JS file, so `main.css` was not edited (025 dropped).
**P4-06. No cross-tab file (024 dropped).** `cartService` and `wishlistService` already listen to the storage event.
**P4-07. Cart pictures (013b added).** A quote line has no image or slug, so `getVariantDisplay(variantIds)` was added to the catalog repository and `productService`.
**P4-08. Price changes.** The cart uses the service's existing `price_changes` shape and shows a notice per line.
**P4-09. Wishlist limits.** `wishlistService.list()` returns product cards only, so removed products are found with `missingIds(ids, cards)` and shown as "no longer available" cards.
**P4-10. Google sign-in** needs the Google provider in Supabase and redirect URLs for `/auth/callback` and `/reset-password`. Until then the Google button shows a clear error.
**P4-11. Open assumptions.** See CONTRACTS 8c (stepper onChange, `price.js`, `a11y.js`, `money.js`).

## Phase 5 decisions
**P5-01. Buy Now** goes through its own `buy-now-service.js` (one explicit line), not through the cart, so the cart is never changed by a Buy Now order. `checkout-source.js` hides the difference from the page.
**P5-02. Guest order by token (resolves P2-11).** New Edge Function `get-order-by-token`; `getForConfirmation` calls it when a token is given. Any mismatch answers NOT_FOUND. Rate limited per IP and per order number; no CAPTCHA because the token is long and random.
**P5-03. After-paid steps wired (resolves P1-47 and P1-53).** `customer_email`, `admin_notification` and `clear_cart` were added to `afterPaidSteps` using the tables from migrations 000400 and 000900. Each step is safe to run twice (email by dedupe_key; notification by a lookup of order + type).
**P5-04. Clear only what was ordered.** `clear_cart` removes only the variants that are in the paid order, so a Buy Now payment cannot empty the rest of the cart. Guests have no server cart.
**P5-05. Admin notification permission** is `orders.view` (from the permission list in CONTRACTS 6b). A paid order that needs attention is `warning`, otherwise `info`.
**P5-06. Order summary title.** The invoice number exists only after shipping, so before that the printable page is titled "Order summary".
**P5-07. Razorpay in the CSP** (hosting.mjs): origins added; still unverified until a real payment is opened in a browser.
**P5-08. Razorpay verify sends the guest token** (razorpay.js edit) because guests could not otherwise be verified.
**P5-09. Still open:** P2-12 (staff-only order columns readable through a customer's grant) needs a migration; P2-10 (cancel order) needs a server function. Neither is in Phase 5.
**P5-10. COD confirmation email.** COD orders never reach after-paid, so `create-order` queues `order_placed` for them (same `dedupe_key` as the online path: `order_placed:<order_id>`). A failed queue is logged, not fatal: the order matters more than the email.
**P5-11. Server order conversion.** Raw server columns are converted to the app's order shape in `orders.js` for both get-order-by-token and lookupGuest (fixed an empty details box).
**P5-12. Broken checkout picture (033).** Root cause NOT found (needs the image address). A fallback was added so a failed picture shows the empty placeholder. This hides the symptom only; keep the item open until the address is checked.
**P5-13. Buy Now input.** Buy Now uses `buy-now-service.js` (P5-01), so the open question about an `items` input in create-order is resolved: create-order already accepts `items:[{variant_id,quantity}]`.

## Phase 6 decisions
**P6-01. Sidebar addresses.** `account-nav.js` assumes `/account/profile` is a route (not in the route list in CONTRACTS 3.3, which has no profile or wishlist account route). Wishlist uses the existing `/wishlist`. RESOLVED: routes.config.js had no profile route, so `account-profile` (/account/profile, template /account.html) was ADDED to it (edit delivered 6 Nov 2026).
**P6-02. Support type keys** (order_inquiry, shipping_issue, cancellation_request, return_refund, exchange_request, product_question, payment_issue, account_problem, general_feedback) are my snake_case version of the PART 7 list. Check against the support_tickets migration in Batch 2.
**P6-03. Return rules shown in the browser** (`order-actions.js`): cancel before packed (pending_payment, awaiting_confirmation, confirmed, processing), request cancellation when packed, return only when delivered and inside `return_window_days` of `delivered_at` (no `delivered_at` = no return). The server decides again.
**P6-04. No cancel_order_tx.** `transition_order` already handles customer cancellation (own order only, moves marked customer_allowed; a packed order only records a request and flags it for staff; paid orders are flagged for refund). The `cancel-order` Edge Function calls it with actor_type 'customer'. Guests cannot cancel (the actor needs a user id). Still to check: that order_status_transitions marks pending_payment, awaiting_confirmation, confirmed and processing -> cancelled as customer_allowed (migration 000600).
**P6-05. Columns hidden from the browser.** Migration 20261106000100 removes internal_note, attention_reason and requires_attention from the customer SELECT grant on orders (P2-12). Migration 20261106000200 removes staff_note and reviewed_by (return_requests) and moderation_note, moderated_by and idempotency_key (reviews). Phase 7-8 must read these through server functions. Any `select=*` on those tables now fails: repositories must name columns. NOT run yet.
**P6-06. Review rules.** One function `submit_review_tx` for new and edited reviews. Hidden or rejected reviews cannot be edited (my choice, so a moderator's decision is not undone by an edit). Title max 100, text 10 to 2000 characters (inside the table limits 120 and 4000).
**P6-07. Support types (corrects P6-02).** The table has `category` and `subject`, no type column. The 9 request types from PART 7 are mapped to a category in the server function (to do, item 045/046).
**P6-08. Cancel from the browser.** `cancel-order` takes { order_id, reason } (reason 3 to 500 characters, because order_status_transitions requires one) and calls transition_order as a customer.
**P6-09. submit-support / request-account-deletion.** submit-support: guests need CAPTCHA (skipped when TURNSTILE_SECRET_KEY is unset, P1-43), 5 per hour per IP; signed-in 10 per hour per user. Client IP read from cf-connecting-ip / x-forwarded-for inside the function (http.ts not seen). Category sent by the browser must be one of the 8 table values (see 046). request-account-deletion only records a row (status requested); a second click returns the open request. Both NOT deployed.

**P6-10. account-shell (024).** The shell takes `{ mount, section, title, session, signOut }` and imports no service, so it assumes no service path. `account.js` (025) must pass `authService.getSession()` and `authService.signOut`. With no session it sends the visitor to `/login?next=` (loginRedirectUrl) and returns null, drawing nothing private. After sign-out it goes to `/`. It imports its own CSS (like toast.js), so main.css needs no new line. ASSUMED (unchecked): `components/states.js` exports `errorState({ error, onRetry })` and `skeleton({ kind, lines, label })` as in CONTRACTS; `core/a11y.js` exports `announce`.
**P6-11. Writes still blocked in the project (found 9 Nov).** `returns-reviews-support.js`, `order-service.js`, `return-service.js`, `review-service.js` and `support-service.js` were uploaded in their Phase 2 state: submit, edit, reply and cancel throw "not available yet", and `profile.requestDeletion` inserts directly into `account_deletion_requests` instead of calling request-account-deletion. Plan items 047-050 fix this.
**P6-12. Shape mismatches to resolve in 050.** `return-flow-state.buildSubmission` sends many items with one reason, but `returnService.submitRequest` takes one `orderItemId` and a `type`; `profileService.uploadAvatar` allows 2 MB while the bucket and adapter allow 1 MB; support-service sends `subject` and `orderNumber` while the table has `category` (P6-07). Decide against the real function code once uploaded.

**P6-13. Return flow (029).** (a) Reasons: the notes define no settings key, so `return-flow.js` uses a built-in list (wrong_size, defective, not_as_described, wrong_item, changed_mind, other) unless a `reasons` array is passed. The server stores the key as `reason_code` (max 40 characters); if create_return_tx only accepts keys from a setting, align the two. (b) Photos: no browser upload helper exists for the return-evidence bucket, and pages and components cannot import Supabase. The photos step therefore shows a notice and lets the customer continue; passing `uploadEvidence(files) => Promise<string[]>` turns the picker on. Item 029 is not a blocker for 032, but a later item should add the upload function (adapter + service). (c) The component imports `returnService` directly because order.js (028) calls `createReturnFlow({ order, formatMoney, onDone })` without a submit function. (d) Item lines use `order.items[].{id, name, color, size, quantity}`; `returned_quantity` is used only if the order carries it (otherwise the full quantity can be chosen and the server decides). One idempotency key per opened flow.

**P6-14. Addresses (030).** Section module `account/addresses.js` (no html, per the Batch 3 NOTE). It reuses `createAddressForm` from checkout with no saved addresses and hides its "Save this address" tick (always saved here). The default is a separate tick: forced on for the first address, disabled when editing the current default. Delete is a soft delete (adapter) and asks first with `confirmDialog`. Display only: addressService and the database check every field again.

**P6-15. Account wishlist dropped, returns list (031, 032).** 031 is not built: `account-nav.js` links the sidebar to the existing `/wishlist` page (P6-01). 032 shows each return request with type, date, item count, reason and status (words from status-labels.js). The plan promised "message history", but `ReturnRepository.listMine` returns no messages and no customer-readable return messages exist, so none are shown; a later item can add them. The list shows no product names or order numbers (the adapter returns only ids); each row links to its order.

**P6-16. Support requests in the account (033).** The routes list has no thread route, so a thread opens at `/account/support?ticket=<id>` inside the same section module. `status-labels.js` has no support map, so the status is shown as stored, humanized, with a neutral badge; the reply box is hidden only when status is `closed` (the server decides again in reply-support). Replies have no server idempotency key: the button is disabled while sending. New requests are made on `/contact` (036).

**P6-17. Settings (034).** "Recent login" is done by asking for the current password and calling `authService.signIn` (a fresh sign-in for the same person) before `authService.updatePassword`; no re-authentication call exists in the service. If sign-in needs a CAPTCHA on your project, this step will fail with the server message. Communication: only the marketing e-mail tick exists (profile field `marketing_opt_in`); order e-mails are always sent. Deletion: confirm box, then `requestAccountDeletion(reason)`; a repeat request answers "already open". Password strength is checked by `authService.updatePassword`; its message is shown under the new-password field.

**P6-18. Account CSS (035).** One shared file `styles/pages/account.css` styles the classes that 025-028 and 032-033 already use (order cards, badges, pager, profile form, avatar). Badge colours use only token pairs (accent-soft/accent-hover, success, warning, error). Like account-shell.css and the other page files it is not inside a cascade layer, so it wins over the `@layer components` rules of basics.css. It is imported by `account.js` (one added line) so every section gets it.

**P6-19. Contact page (036).** `contact.html` replaces the placeholder (noindex removed; real title and description). The form uses `validateSupportForm` / `toSupportPayload` and `supportService.submitRequest`; guests pass the CAPTCHA (`createCaptcha`; no site key = no widget, the server decides, P1-43). Signed-in customers get their email and name pre-filled and a list of their latest orders (first page only) for the related order. **No attachment field:** the notes name a `support-files` bucket but no browser upload function exists, and pages cannot import Supabase; add an adapter + service function later. **Store details:** keys `store_name`, `support_email`, `support_phone` are from P2-22; `business_hours` is my assumption. A missing key is not shown, so nothing is invented. The reference number shown is the ticket number.

**P6-20. Content page (037).** `page.html` replaces the placeholder: noindex, canonical and og:url are removed (a fixed canonical for every slug would be wrong; per-page SEO tags come in Phase 9). `page.js` reads `title`, `body_html` (rendered by the service), and optionally `updated_at`, `meta_title`, `meta_description` (assumed column names, not checked against the content migration). The table of contents is built from the drawn `h2`/`h3` elements (ids added, existing ids kept) so links always match the page, and it shows only with at least `TOC_MIN_HEADINGS` (3) headings; `extractHeadings` from content-toc.js is therefore not used by the page. The text is only put on the page through `setSafeHTML`.

**P6-21. Policy page templates (038).** The file lives in `supabase/seed/`, NOT in `supabase/seed/demo/`: demo files only hold rows with `is_demo = true`, which are removed before launch, but these pages are the real starting text for the live site (`is_demo = false`, slugs without the `demo-` prefix, so they never clash with 005_content.sql). All 5 are `published` so the footer links (041) work in development, and each starts with **TEMPLATE - REVIEW BEFORE LAUNCH**; values in [BRACKETS] must be filled in. The text is not legal advice. The return window in the Returns text (7 days) must match `return_window_days`. `on conflict do nothing` means a re-run never overwrites text you edited. Phase 9 must fail the launch check while a published page still contains the marker.

## Phase 7 decisions (admin foundation)
**P7-01. Staff check needs the second factor first.** `has_permission()` and `is_staff()` only answer for a session at aal2, so before MFA the browser cannot know whether someone is staff. The guard therefore sends ANY signed-in person without a verified authenticator to /admin/security.html, and anyone with one to the code step; only at aal2 does `admin_whoami()` (migration 20261110000100) say staff or not. A customer can enrol an authenticator, which grants nothing: staff rights exist only as a staff_members row. `admin_whoami` returns { is_staff, role_key, display_name, permissions } and is used for the sidebar and guard only (display); every action stays checked by has_permission/RLS.
**P7-02. No CAPTCHA on the admin login yet.** The captcha component was not uploaded for this batch. If Supabase Auth CAPTCHA is turned on for sign-in, admin sign-in will fail until `components/captcha.js` is wired into login.js. Rate limiting for admin login is whatever Supabase Auth provides.
**P7-03. MFA methods live in the existing auth adapter.** `whoAmI`, `listAllMfaFactors`, `enrollTotp`, `verifyMfa`, `removeMfaFactor` were added to `adapters/backend/supabase/auth.js` (no new adapter or registry change); `services/admin-access-service.js` wraps them. The last verified authenticator cannot be removed. Stale unverified factors are removed before a new enrolment.
**P7-04. Page permissions in one table.** `src/admin/lib/nav-config.js` `PAGE_PERMISSIONS` drives both the sidebar and the guard; unknown pages need `staff.manage` (closed by default). Each value is "any of" the listed permission keys; `null` means any verified staff. Keys are the 25 in migration 20261031000200.
**P7-05. QR code.** Supabase returns the QR as an SVG string; `security.js` parses it and copies only svg/g/path/rect/title elements and a short list of attributes. It is never inserted as HTML. The text key is always shown too.
**P7-06. Admin pages are real files** (admin/login.html, security.html, access-denied.html) with their own script under src/admin/pages/. They call `initAdminPage()` from src/admin/guard.js, not bootstrap.initPage (no storefront navbar, cart or wishlist).
**P7-07. Batch 3 built out of order.** 021, 022 and 024 only use the shared drawer, modal, form-field and toast, so they were written first; 019, 020 and 023 wait for nav-config, breadcrumbs, table-state, date-range and guard to be uploaded (those files were not in this session). Admin CSS lives in `src/styles/admin/` and is imported by the component (`import '../../styles/admin/x.css'`), like the storefront components. `confirmAction()` returns `{ confirmed, reason }`; with `onConfirm` the dialog stays open while the call runs and shows a toast on failure. The reason rule (5 to 500 characters) is a client help only; the server must also require and store it (audit log). The shared `confirmDialog` in modal.js is kept for plain yes/no questions. Stat card change text is never colour-only (arrow plus hidden words).
**P7-08. Batch 3 shapes.** `mountAdminLayout({ ctx, title })` needs `<div id="admin-app"></div>` in the page and returns `{ content, main, setTitle, setBreadcrumbLabel, setActions, topbarExtras }` (the bell goes into `topbarExtras`). Sidebar collapse is remembered in localStorage (`sf-admin-sidebar-collapsed`, failures ignored); below 1024px the sidebar is a left drawer. Sign out calls `authService.signOut()` (contract) and goes to /admin/login.html. `createDataTable` ASSUMES `fetchPage(query) -> { rows, total }` where `query = toQuery(state)`; the admin services in Phase 8 must return that shape and allow-list `sortBy` and filter keys on the server. Table state is kept in the address bar (`page`, `size`, `sort`, `dir`, `q`, `f_<key>`) with replaceState. Selection exists for the current page only. Bulk `onRun` returning `false` means cancelled (no reload). `createDateRangePicker` returns `{ preset, range, previous }`; custom ranges are validated by `validateCustomRange`. `src/admin/lib/layout-state.js` (added) holds `activeNavKey` and `roleLabel`.
**P7-09. Dashboard functions (025).** `admin_dashboard_summary(from, to, include_demo)` needs `analytics.view`; `admin_dashboard_attention(include_demo)` needs any active staff at aal2 and returns each count only when the person holds that module's permission (otherwise JSON null), so the page shows only the cards a role may see. Both are SECURITY DEFINER and check permission first (they read tables the browser cannot). Range is at most 366 days, days are Asia/Kolkata. **"Order value"** counts orders in confirmed, processing, packed, shipped, delivered (cancelled, expired and unpaid-online orders are not sales; COD orders count from confirmation, not from payment): please confirm this with your accountant. Customers = distinct user or email. Refunded = refunds with status processed, by processed_at. Low stock = available above 0 and at or below the variant threshold; out of stock = available 0 (inventory rows only; product active/archived status is not checked because the variants table was not uploaded). Demo rows are hidden unless include_demo is true (the dashboard will show a "Include demo data" switch). t06 (028) inserts one demo order with status confirmed directly; if a trigger refuses that, copy the message to me.
**P7-11. Notifications bell (029).** Mounted by `layout.js` (existing file, edited: 4 lines) for anyone whose `who.permissions` has `notifications.view`; display only, the database returns only rows the person may see. No live socket: unread count refreshed every 60 seconds while the tab is visible, list loaded when the panel opens (the spec allows "a sensible refresh mechanism"). "Dismiss" sets `resolved_at` (the row is kept); "Mark as read" sets `is_read`, `read_by`, `read_at` (the only columns the browser may update). The button is text ("Notifications" plus a count) because I had not seen `icons.js`, so I did not guess an icon name.
**P7-12. Notification links point at Phase 8 pages** (`order-details.html`, `request-details.html`, `product-edit.html`); they 404 until Phase 8. A full `admin/notifications.html` page is not in the Phase 7 plan and is not built. Unknown entity types get no link.
**P7-13. Activity log (030) is read-only.** Filters: item type (exact table name), action (contains), from and to (India days, `to` is inclusive), plus a search over action and item id. "Who" shows the role and the first 8 characters of the actor id: names are not shown because a person with only `audit.view` cannot read `staff_members` or `profiles`. Demo rows are shown with a "(demo)" tag, not hidden. Secret-looking keys (token, secret, password, hash, otp, api key) in a change summary are shown as `[hidden]`, and long values are cut at 120 characters.
**P7-14. Staff page (031) rules.** The list is a direct read of `staff_members` with the role; staff have no email column, so they are listed by name and id (the invitation email address is not stored here). All changes go through the Edge Function `admin-staff-actions`; the Owner rules and the audit row are in the database functions behind it. Display rules in `canActOnStaff()` only hide buttons (your own row, Owner rows when you are not an Owner). Disabling uses an inline "Yes, disable" step instead of `confirmAction()` because I had not seen `confirm-dialog.js` and did not want to guess its arguments. The page also checks `staff.manage` itself and goes to `/admin/access-denied.html` if it is missing (the guard already does this through `PAGE_PERMISSIONS`).
**P7-15. Existing files edited in Batch 5 (you asked me not to rewrite existing files, so this is the full list):** `src/admin/layout.js` (bell) and `src/adapters/backend/supabase/index.js` (merge three more repositories into `auth`). Nothing else.
**P7-16. Resume note.** 026 and 027 were reported missing once (`[MISSING]` list); the files were then uploaded and found complete with their END OF FILE marker, so they stay ticked.
**P7-17. UNVERIFIED assumptions in Batch 5 (I have not seen these files):** `adapters/backend/supabase/errors.js` `unwrap(result)` accepts the full `{ data, error, count }` response and leaves `result.count` readable (I used it that way, as `admin-analytics.js` does); `toast.success/info/fromError` (CONTRACTS 8); `createFormField` accepts `as: 'select'`, `options`, `required`, `maxlength` and `setValue('')` clears it (CONTRACTS 8; the data table already uses `as:'select'`); `h()` passes `onSubmit`, `noValidate` and `open` through; `error.context.json()` exists on a failed `functions.invoke`; Vite finds `admin/activity-log.html` and `admin/staff.html` by itself (ARCHITECTURE section 3). If a page fails, the Console message names the file to send.
**P7-18. Acceptance (PART 4, Phase 7), honest status.** (a) "A user without staff rows cannot load admin data": database side tested by t06 (owner-reported 33 checks); a browser check with a non-staff account was NOT done. (b) "Each role sees only its modules": t06 plus the sidebar tests; only the Owner role was seen in a browser. (c) "Dashboard shows correct empty states on an empty database": the owner opened the dashboard (10 Nov) and saw the cards and the Sales section (owner-reported, no screenshot of the empty state text). (d) "Optimistic-locking conflict path demonstrated": `edit-conflict.js` is unit-tested only; no page uses it until Phase 8 forms exist, so it is NOT demonstrated end to end yet.
**P7-19. Browser check, 10 Nov 2026 (owner-reported, screenshots of login, security and staff pages).** Sign-in, MFA set-up, the access check, the layout, the bell (count 1), the dashboard, the staff list (role Owner) and the activity log all load. The invite form answered "We could not invite that email. If it already has an account, add that account instead." when the owner typed their OWN email: this is the designed answer of `admin-staff-actions` (it cannot invite an address that already has an account) and is not a bug. Console errors were not reported.
**P7-20. Two small bugs found (FIXED 10 Nov 2026, see P7-22; not re-checked in a browser).** (1) The QR code on /admin/security.html shows as a solid black square. `security.js` copies only svg/g/path/rect/title elements and a short list of attributes (P7-05); the likely cause is a dropped attribute (for example the fill colours or the viewBox), but I have not seen the file or the SVG Supabase returned, so this is a guess. The typed key works, so the first Owner is not blocked; a second staff member who scans would be. Plan 058. (2) The top bar shows the role "Staff" for an Owner: `roleLabel(who.role_key)` in `layout-state.js` falls back to "Staff", so `who.role_key` is probably empty or named differently in `admin_whoami()`; the staff table shows Owner correctly (it reads the role directly). Plan 059. Both need the named files uploaded before I touch them.
**P7-21. Not yet tested in a browser (Batch 5 actions):** invite with a new email, add an existing account, change role, disable and enable (inline confirm), bell Mark as read and Dismiss, activity-log search and filters.
**P7-22. Fixes for 058 and 059 (10 Nov 2026, written, NOT run in a browser).** (1) 059, cause found: `auth.js` `whoAmI()` returns camelCase (`roleKey`, `displayName`), but `layout.js` read `who.role_key` and `who.display_name`, which do not exist, so `roleLabel()` fell back to "Staff" and the top bar showed the email instead of the display name. Fixed in `layout.js` only (two reads and one comment); `layout-state.js`, `auth.js` and the SQL were correct and were not changed. Other files that read `who.role_key` or `who.display_name` were not checked: search the project for `role_key` in `src/admin`. (2) 058, cause ASSUMED not confirmed: the page CSS probably overrode the SVG's `fill`/`stroke` attributes. `security.js` `copySafe()` now also sets fill and stroke as inline styles (values checked against a colour pattern), allows `stroke-width`, `stroke-linecap`, `stroke-linejoin`, and gives the picture a size (`min(100%, 12rem)`). If the square stays black, send the SVG text from the browser (F12, Elements).
**P7-23. Dashboard numbers (10 Nov 2026, owner screenshot).** In the stat cards the display font drew 1 as "I" and 0 as "O" (old-style figures). `.a-stat__value` in `cards.css` now has `font-variant-numeric: lining-nums tabular-nums`. UNVERIFIED: whether the self-hosted font file includes lining figures; if the numbers do not change, the font lacks them and the fix is to use the body font for the value (I do not know its token name, send `tokens.css`). Other places that use `--font-display` for numbers (chart totals, tables) were not checked.
**P7-24. QR code, second attempt (10 Nov 2026, owner screenshot).** After P7-22 the QR was still black, with a fine grid visible: the small squares are drawn but all filled black. Probable cause (ASSUMED, I have not seen the SVG text): Supabase colours each shape with `style="fill:#..."`; `security.js` allowed only attributes, so the white background and the colours were lost and everything defaulted to black. `copySafe()` now reads `fill` and `stroke` from `style` (nothing else from it), checks them against the colour pattern, allows polygon and circle shapes, and sets `shape-rendering: crispEdges`. P7-23 (numbers) is CONFIRMED fixed in the browser.

## Phase 8-A decisions (categories, collections, navigation)

- **P8-1** Reorder is one database function call with the ids of one sibling group, not many updates.
- **P8-2** "Archive" hides from the shop (`is_active = false`). Delete is allowed only when no product, sub-category or FAQ uses a category, and no product is in a collection.
- **P8-3** The four alias collections (`new-arrivals`, `sale`, `trending`, `featured`) cannot change their slug and cannot be deleted (trigger in the database, message in the service).
- **P8-4** Categories and collections have no version column: edits compare `updated_at` (`CONFLICT_VERSION`). The form shows a "Reload" button after a clash; there is no silent overwrite.
- **P8-5** SEO fields `meta_title` and `meta_description` were missing from the catalog tables; migration 20261111000100 adds them.
- **P8-6** Navigation items and categories are limited to two levels in the admin and the database trigger; menu keys come from the seed, the admin only renames menus.
- **P8-7** Reorder uses "Move up / Move down" buttons, not drag and drop (keyboard, screen reader and phone friendly; no new library).
- **P8-8** Image: the forms take a storage path as text. A real upload needs an admin storage flow that does not exist yet (open item for a later Phase 8 module).
- **P8-9** ASSUMED, unchecked: `AppError` keeps its third argument as `error.details`, so pages read `error.details.errors`; if wrong, field errors show only as the general message. Also assumed: `createFormField` accepts `type: 'datetime-local'` and `setError('')` clears an error; `createDrawer` may or may not attach itself, so pages append the drawer to `document.body` when it is not connected.
- **P8-10** The Collections page filters and searches in the browser (the service returns all collections, a short list) instead of `createDataTable`, because the exact `toQuery` shape was not seen.
- **P8-11** `nav-config.js` now has `collections` in the Catalog group and falls back to a capitalised page key when `ADMIN_PAGES` has no label, so a missing label cannot break the whole sidebar.
- **P8-12** Product assignment has a screen for collections only (hand-picked type); the category assignment exists in the service but has no screen in 8-A.

## Phase 8-B: Products

- **P8B-1** One database function saves a product with its variants, pictures and FAQs in one step with a version check (D35): all or nothing.
- **P8B-2** Delete: hard delete when nothing refers to the product; soft delete (hidden, web address freed) when only the stock ledger does; refused when it has order history (archive instead). A removed size is erased if nothing refers to it, otherwise retired and its SKU renamed.
- **P8B-3** CSV import creates NEW products only (an existing slug or SKU is refused). The page checks the file with the Edge Function `csv-import-validate` first, then sends all rows to the commit function, which checks again in the database; every row is valid or nothing is imported. A sale needs a price and both dates.
- **P8B-4** Pictures: the browser makes 3 WebP widths (480, 960, 1600), uploads them one by one to `product-images`; the product saves the paths and alt text (required). At most 12 pictures (my limit). Duplicates share picture files; files are deleted only when no row uses them, and the service deletes them after a successful save.
- **P8B-5** Stock is not on the variant row. "Opening stock" is only the starting quantity of a NEW size; later changes belong to the Inventory module. The list shows no stock.
- **P8B-6** A published product needs a tax class (database CHECK), a category and one active size; the form says so before saving.
- **P8B-7** Bulk: `change_category` leaves the product in only the chosen category. The page shows a preview (`planBulk`) and sends only the products the action can change. Bulk delete is all or nothing.
- **P8B-8** Restore from archive gives a draft. "Scheduled" in the list means published with a future `publish_at`.
- **P8B-9** The form has no separate weight (weight is per size) and no "material" box (the `fabric` column covers it).
- **P8B-10** Pictures uploaded but never saved are removed when the person removes them on the page; if the person just leaves the page, the files stay in storage (harmless, can be cleaned later).
- **P8B-11** `csv-import-validate` takes `{ csv }` and answers `{ result }` (confirmed from its `index.ts`).
- **P8B-12** ASSUMED, unchecked in a browser: `createFormField` accepts `type: 'datetime-local'`; `AppError.details.errors` carries field errors; `createAdminDrawer` has `setTitle/setBody/setActions/open/close`; the products list and the form behave as written (only a Node syntax check was run).

## Phase 8-C: Inventory

- **P8C-1** One database function applies a stock change (add, remove, or set to a counted number) with a required reason and writes the history row in the same step, under a row lock. The browser never writes `inventory` or `inventory_movements` (no grants, also checked by t09).
- **P8C-2** Stock can never go below the units reserved for open orders (D10), never below 0, and a change that does not change the number is refused.
- **P8C-3** The history is append-only (the existing trigger and revoked grants); the admin cannot edit or delete a history row.
- **P8C-4** The list shows one row per size (variant); the page needs `inventory.view` or `inventory.manage`; changes need `inventory.manage`. Reads go through `admin_inventory_list` (not direct table reads), so searching by product, SKU, size and colour is one query.
- **P8C-5** Reason keys are the admin's own (`restock, correction, damaged, lost, other`) and are stored as `reference_type = 'admin_<key>'`; the ledger `reason` is mapped (restock, lost, other -> adjustment; correction -> correction; damaged -> damage). The ledger's allowed reasons were not widened, so existing checks are unchanged.
- **P8C-6** A threshold of 0 turns the low-stock warning off. Status: out = available 0 or less; low = a threshold above 0 and available at or below it; otherwise ok.
- **P8C-7** The change call can carry `expectedOnHand`; if the stock changed since the drawer opened, the database answers CONFLICT_VERSION and the page reloads.
- **P8C-8** "Frequent stockouts" = a ledger row that took a size from above zero to zero, counted per product, 2 or more in the last 90 days (from the running total of the ledger, so it relies on the opening ledger row that product save writes). Demo or seeded stock without opening ledger rows may be missed.
- **P8C-9** The service checks reasons with its own short list and does not import `inventory-model.js`; the page and drawer use the model. The CSV text is made by the page (`inventoryCsv`), the service returns rows only.
- **P8C-10** Every change is also written to the audit log through `private.catalog_audit` with entity type `inventory` (t09 check 29 passed).
- **P8C-11** ASSUMED, unchecked in a browser: `createDataTable` accepts `bulkActions: []`, a `filters` select and rows with an `id`; `createAdminDrawer` `setBody/setActions/setTitle` are used on each open; `profiles.full_name` shows as the staff name; the CSS uses `--space-2`, `--space-3`, `--space-4` with rem fallbacks and the palette tokens listed in the notes (only a Node syntax check was run).

## Phase 8-D: Orders
- **P8D-1** Staff status changes go through `admin_order_change_status`, which checks `orders.manage` and then calls `transition_order`. Nothing else changes `order_status`.
- **P8D-2** Staff cannot move an unpaid online order (`pending_payment`) to confirmed, and can never set `expired`: the verified payment or the expiry job does that. In `pending_payment` staff can only cancel.
- **P8D-3** Cancelling needs a reason of 5 to 500 characters. The reason is saved in the order history (staff-only) and the audit log.
- **P8D-4** Tracking is typed by hand (D21): courier, number, optional https link. Allowed once the order is packed, shipped or delivered. It creates a customer-visible event that holds only courier and number.
- **P8D-5** Internal notes are staff-only `order_events` (`internal_note`, 1 to 1000 characters). The column `orders.internal_note` stays unused.
- **P8D-6** No button can mark an order paid. The details page shows payments read only.
- **P8D-7** The list shows count cards (New, Awaiting confirmation, Needs attention, Return requested) from the `counts` the list function returns. The cards are not links, because the address-bar format of filters belongs to `table-state.js`.
- **P8D-8** The list function does not return shipping method, subtotal, discount, shipping charge or COD charge, so those columns of the CSV export are empty and the list has no shipping-method column. A later change to `admin_orders_list` can add them.
- **P8D-9** ASSUMED, unchecked in a browser: `createFormField` accepts `value`, `maxlength`, `as: 'textarea'` and returns `getValue()` and `el`; `adminProductService.imageUrl(path)` accepts an order item `image_path`; `confirmAction` shows its own error toast and stays open when the status change fails; `h()` ignores `null` children; `table-state.js` reads a filter named `filter` from the address bar; the CSS uses only tokens from PART 2 (only a Node syntax check was run).

## Phase 8-E: Returns and Refunds
- **P8E-1** Staff move a request only along the review steps (submitted, under review, approved, rejected, closed) through `admin_return_change_status`. Staff can never set `refund_processing` or `refunded` by hand; the refund flow does.
- **P8E-2** A refund is created only by the `create-refund` Edge Function. `admin_return_refund_begin` only sets `refund_processing` (no refund row); `admin_return_refund_abort` undoes it when the refund never started. t11 checks that no refund row is created by these functions.
- **P8E-3** After a NETWORK error nothing is undone and the page resends the SAME idempotency key, so the customer cannot be refunded twice. The key is renewed only after a definite answer.
- **P8E-4** Refunds apply only to paid ONLINE (Razorpay) orders. Cash on delivery refunds belong to the Payments module; the page shows a hint instead of the form.
- **P8E-5** "Item received" has its own function, needs the condition of EVERY item, and is only for approved RETURNS. Unopened and good items are restocked once through `return_restock`; damaged and not-as-described items are marked received but not restocked. A second receive is refused (t11).
- **P8E-6** Rejecting needs a reason of 5 to 500 characters. Reasons and staff notes are staff-only `order_events`; the customer only gets a `return_update` email (no staff text), once per status through `dedupe_key`.
- **P8E-7** `return_requests` has no amount columns, so the list works out the requested amount (items' unit price x quantity) and the approved amount (sum of non-failed refunds for the request).
- **P8E-8** Approving a cancellation request does NOT cancel the order. Staff cancel it on the order page; the actions panel says so.
- **P8E-9** The refund amount defaults to the requested items total, limited to what is still refundable (order total minus non-failed refunds); the database and the Edge Function check again.
- **P8E-10** KNOWN GAP: `create-refund` does not update a refund that Razorpay finishes later (stated in its own header). A refund shown as "processing" may need a later change in the Payments phase.
- **P8E-11** Evidence photos are not shown (private bucket, no signed-link code yet). Exchanges stay deferred (D17).
- **P8E-12** ASSUMED, unchecked in a browser: the `nav-config.js` permission keys for the two pages; the customer comment column name (the page tries `customer_comment`, `comment`, `comments`, `details` and hides the block if none exists); `confirmAction` stays open and shows the error when its action throws; `createFormField` accepts `inputmode: 'decimal'`; the data-table select filters use the keys `status` and `type`; `RETURN_STATUS_FILTERS` works directly as select options.

## Phase 8-F: Customers
- **P8F-1** Account status words are `active`, `restricted`, `disabled`; staff may move between any two. Restricting or disabling needs a written reason of 5 to 500 characters; re-activating does not. Stored on `profiles` (`account_status`, `status_reason`, `status_changed_at`, `status_changed_by`).
- **P8F-2** A status change goes through the Edge Function `admin-customer-actions`, because blocking a login needs the service-role key. `disabled` bans the sign-in (about 100 years); any other status lifts the ban. If the ban call fails, the status is put back and the caller gets an error, so the flag and the login never disagree. A person already signed in keeps their session until it expires.
- **P8F-3** KNOWN GAP: `restricted` is a flag only. It does not stop sign-in or ordering; that needs a change to `create_order_tx` (not seen in this step).
- **P8F-4** The function that sets the status is callable only by the service role. The browser cannot call it, and a guard trigger refuses any status change a customer tries on their own profile (t12 checks 5, 6, 18).
- **P8F-5** Staff may edit only name and phone (never the email). Staff cannot change their own account status, and cannot disable an account that is also staff (those are managed on the Staff page).
- **P8F-6** Lifetime value = total of ELIGIBLE orders minus their processed refunds, never below zero. Eligible = not pending_payment, awaiting_confirmation, cancelled or expired, AND (paid, partially refunded, refunded, or delivered). Order count ignores pending_payment and expired orders. Both come from one database function (`private.customer_stats`) used by the list and the details page.
- **P8F-7** Orders placed as a guest (no account) do not appear on any customer; the details page shows only orders linked to the account.
- **P8F-8** Notes, profile edits and status changes are staff-only rows in `customer_events` (append-only, closed to the browser) AND rows in `audit_log` (entity types `profiles` and `customer_notes`). Audit summaries hold only field names and status words: no free text, phone or email.
- **P8F-9** The customer's email comes from `auth.users` (profiles has no email column). No password, token or other auth secret is read anywhere; the details page shows only email, confirmed yes/no and last sign-in time.
- **P8F-10** customer-model validators return `{ ok, errors: [] }`, unlike order-model (`{ valid, errors: {} }`); `adminCustomerService` converts them to `{ field: message }`.
- **P8F-11** A bug found by the owner running t12: `v_fields := v_fields || 'name'` made Postgres read `'name'` as a whole array. Fixed with `array_append(v_fields, 'name'::text)`; the migration was re-run and t12 passed (32 checks). Lesson: add to a `text[]` with `array_append`.
- **P8F-12** ASSUMED, passed in t12 so now confirmed: `auth.users` accepts the minimal test insert, `staff_members.display_name` exists, `audit_log` accepts entity types `profiles` and `customer_notes`. STILL UNCHECKED: the Edge Function (not deployed or run), the error body shape read in `admin-customers.js`, and whether `scripts/check-rls-coverage.mjs` needs `customer_events` added.
- **P8F-13** Customers pages (Batch 3) reuse the returns/orders page patterns and classes (`a-orders__*`, `a-timeline__*`); only `customers.css` extras are new. The list filter is one "Show" select (key `status`) over `CUSTOMER_STATUS_FILTERS`; sort keys are the column keys (`lifetime_value` sorts by value, shown from `lifetime_value_minor`).
- **P8F-14** ASSUMED, unchecked (service not re-read this session): `adminCustomerService.list` reads the filter from `query.filter` or `query.filters.status` (the page sends both), and the sort/direction/page keys from the data-table query like the returns page. If the filter or sort does nothing in the browser, check admin-customer-service.js.
- **P8F-15** The status buttons are hidden for a staff account (managed on the Staff page); "Restricted" is described honestly in the page as a staff marker that does not yet block sign-in or ordering (see P8F-3). Customer-facing text is never shown: the reason and notes are staff only. Stored profile fields are shown as text (textContent via `h`), never as HTML.

- **P8G-1** Status words: the database words are kept (open, pending_staff, pending_customer, resolved, closed). "New" and "In progress" from the brief are NOT separate states: "Open" = new or reopened, "Waiting for staff" = the customer replied, "Waiting for customer" = staff replied.
- **P8G-2** Staff moves: open or waiting for staff -> waiting for customer, resolved, closed; waiting for customer -> waiting for staff, resolved, closed; resolved -> open, closed; closed -> open. A staff reply moves the request to waiting for customer by itself. Assign, priority, status and notes are database functions (support.manage) with audit rows holding status words only.
- **P8G-3** Private notes are `support_messages` rows with `is_internal = true` and do not touch `last_message_at`. Customers cannot read them (checked in t13).
- **P8G-4** A reply goes through the Edge Function `admin-support-reply`, which queues ONE `email_outbox` row (template `support_reply`) only when email is configured; otherwise the reply is saved as `not_sent` and the page says so plainly. The details page shows the real email state (queued, sent, failed, not sent). "Sent" is shown only after the email worker marked it sent.
- **P8G-5** Attachments are listed by file name and size only (the bucket is private). The history is the message thread plus the audit log (no separate events table).
- **P8G-6** Assignee: any active staff member with `support.view` (the `assignees` list from the database).
- **P8G-7** Confirmed by t13 (ALL 33 CHECKS PASSED, owner-reported): audit_log accepts `support_requests` and `support_notes`; `email_outbox` accepts template `support_reply`; customers cannot read internal rows; `staff_members.display_name` exists. STILL UNCHECKED: the Edge Function (not deployed or run) and the error body shape read in `admin-support.js`.
- **P8G-8** Pages (Batch 3) reuse the customers page patterns and classes (`a-orders__*`, `a-timeline__*`); only `requests.css` extras are new. ASSUMED, unchecked (I did not have the repository or SQL this session): the details answer of `get()` is read defensively. `request.id` or `request.request_id`; messages use `author_type` (or `sender_type`/`from`), `body` (or `message`), `is_internal`, `created_at`, `author_name`, `email_status`; `assignees` use `id` and `name` (or `display_name`/`email`); history comes from `events` or `history` if present (hidden if absent); list counts come from keys unresolved, pending_staff, unassigned, mine. If a card shows a dash or a name is missing in the browser, tell me what the Console or the page shows and I will match the real names.
- **P8G-9** The reply box is hidden for a closed request (re-open first). Status changes ask for confirmation; no reason text is needed.

## Phase 8-H: Coupons (11 Nov 2026)
- **P8H-1** State words are worked out, never stored: disabled, then expired (ends_at <= now), then scheduled (starts_at > now), then fully used, then active. "Times used" counts redemptions in status pending or redeemed (the same rule as `quote_cart`).
- **P8H-2** A coupon that has been used (any redemption row) cannot be deleted and cannot change its code; it can be switched off. Other fields stay editable. Confirmed by t14.
- **P8H-3** Per-product and per-category eligibility is NOT built: the table has no such columns (P1-15). Only "first order only" and "not on sale items" exist. Buy-X-get-Y stays cut (D09).
- **P8H-4** Percent is typed as a plain percent (up to 2 decimals) and stored as basis points. A maximum discount applies to percentage coupons only. A per-customer limit cannot exceed the total limit.
- **P8H-5** Confirmed by t14 (ALL 42 CHECKS PASSED, owner-reported): the audit trigger on `coupons` writes audit rows, `version` rises on every update, and `coupon_redemptions` accepts the columns used by the test.
- **P8H-6** Pages (Batch 3) follow the requests/customers patterns (`a-orders__*` classes; `coupons.css` holds only extras). ASSUMED, unchecked in a browser: `createFormField` accepts `type: 'datetime-local'`; `error.details.errors` carries field errors; list rows carry `version`; `createAdminDrawer` is appended to `document.body` by the page; `createDataTable` accepts a column with no sort (`actions`, `discount`, `state`); `table.reload()` and `table.getState()` exist; the CSS falls back to `inherit` when `--color-text-muted` does not exist.
- **P8H-7** Switch on/off sends the row version, so a clash shows the database message and the table is not reloaded until the person reloads. Soft warnings in the form (for example "never stops by itself") never block saving.

- **P8I-1** Four states: pending, approved, hidden, rejected (D16). Rejected may go back to approved or pending.
- **P8I-2** "Investigate" = a private staff note on the review; the state does not change.
- **P8I-3** Hiding or rejecting needs a reason of 5 to 500 characters, saved in the audit entry. Approving or sending back to waiting needs none.
- **P8I-4** A customer is shown by name and order number, never by email.
- **P8I-5** The page never changes a rating. The existing trigger recalculates it from approved reviews only (t15 checks this).
- **P8I-6** The customer star-rating filter (1 to 5) is NOT built: the database function only has a low-rating filter. Sorting by rating is available instead.
- **P8I-7** The reason box and note box are plain textareas inside `review-actions.js` (no dependency on form-field.js). Moves and notes send the row version (D35).
- **P8J-1** Bodies are Markdown only (D14). The preview uses the shop's own `renderMarkdown()`; no user HTML or JavaScript is published.
- **P8J-2** "Scheduled" is worked out (published with a future publish time), never stored. Only articles can be scheduled; banners cannot start later; announcement bars use their own start and end times.
- **P8J-3** Saving never changes the state. Publish, Unpublish and Archive are separate buttons that save first and then call `setState`.
- **P8J-4** Order of sections, banners and bars is changed with Up / Down buttons (no drag and drop), saved at once through `reorder`.
- **P8J-5** Announcement bars are switched on or off with `setActive`; the other kinds use draft / published / archived.
- **P8J-6** A new article or page can only be published straight away; Unpublish and Archive appear after it is saved. The cover picture of an article is a typed storage path (no upload button yet); sections and banners have an upload button.
- **P8J-7** The collection of a "featured collection" section is typed as a slug (no collection list service was available to the form).
- **P8J-8** The picture upload in `content.js` calls `getRepos().storage` directly because `adminContentService` does not expose upload; this is the only direct repository call from a page.
- **P8J-9** The row version is sent with every write (D35). A version clash shows "Someone else changed this ... reload the page and try again".

- **P8K-1** PIN codes are added by pasting a list (one PIN per line, or "PIN, city, state, yes/no"), not one by one. One audit row is written per bulk change.
- **P8K-2** States must be the exact official name (GST depends on it); spelling variants such as "&" and capital letters are corrected to the official name, anything else is refused.
- **P8K-3** A zone or rate that orders point at is switched off, never deleted. The default zone cannot be deleted or switched off.
- **P8K-4** The Cash on Delivery charge is the setting `cod_charge_minor`. The server adds it at checkout; the page shows no price calculation.
- **P8K-5** Rate methods are only standard and express (database rule); one rate per zone and method.
- **P8K-6** Zones need states and a default switch; a PIN code needs a zone and a state (taken from the list or from the "state for PIN codes that have none" box).
- **P8K-7** Zone and rate versions are sent with every write (D35). A clash shows "Someone else changed this ... reload the page and try again".
- **P8K-8** The PIN panel changes PINs by the pasted list (Apply to these PIN codes) or one row at a time; there is no row-selection table. Removing needs a confirmation.
- **P8K-9** A provider adapter interface is kept for later; only manual tracking exists now (D21).
- **P8K-10** The page shows rates only as a preview in plain words; `quote_cart` stays the only place that works out shipping. Orders already placed keep their own totals.

## Phase 8-L: Payments
- **P8L-1** Staff can only reconcile Cash on Delivery (collected or not collected) and add private notes. Online payment status is never changed by hand: it comes from the provider's verified answers and webhooks.
- **P8L-2** Cash can be marked collected only after the order has shipped (the database refuses earlier). A reconciled payment cannot be reconciled again.
- **P8L-3** The financial summary counts money that finished: payments that became paid in the date range (online confirmed + Cash on Delivery collected) minus refunds processed in the range. Pending refunds are not counted. Pending and failed figures count payments created in the range. Definitions are printed under the numbers.
- **P8L-4** Dates are India calendar days, both ends included. The summary and the list use the same range.
- **P8L-5** A payment has no version column; its version is `updated_at` in microseconds (D35 still applies to reconcile).
- **P8L-6** The webhook payload is never returned to the browser; no card data or secrets are stored or shown. Provider references are shortened in the list and full in the drawer.
- **P8L-7** Notes and reconcile history are written to `order_events` (event types payment_note, cod_collected, cod_not_collected, metadata holds payment_id and reference); the payments table gets an audit trigger.
- **P8L-8** "Needs attention" = a failed online payment, a Cash on Delivery payment still open on a delivered order, or a failed refund. The database decides this flag.
- **P8L-9** Batch 1 status words were assumptions; the real statuses are created, pending, paid, failed. `payment-model.js` keeps the extra words harmlessly and gained `created`.
- **P8L-10** The CSV export uses the same filters and date range as the list (up to 5000 rows) and is safe against spreadsheet formulas.

## Phase 8-M: Analytics / Reports
- **P8M-1** A "counted order" is an order that is not cancelled or expired AND whose payment_status is paid, partially_refunded or refunded (online confirmed, or Cash on Delivery collected; paid and later refunded still counts). Revenue = total_minor of counted orders by the India day placed. The same rule feeds revenue, average order value, products, categories, coupons and returning customers.
- **P8M-2** The Orders-over-time report counts ALL placed orders (any state) so demand stays visible; its columns count how the customer chose to pay (labels "Chose online" / "Chose Cash on Delivery", changed from "Paid online").
- **P8M-3** The "Refunded" column of the revenue report counts only refunds of counted orders, so Net never removes the same money twice (a cancelled and refunded order is not revenue). The Refund totals report counts ALL processed refunds by the day they were processed.
- **P8M-4** One database function `admin_report_get` serves all 12 reports: one permission check, one place for the rules. It is read only and writes no audit rows.
- **P8M-5** Limits: top 20 products and categories, up to 100 coupons, up to 500 low-stock rows; a range is at most 731 days; day grouping at most 366 days (week or month beyond that); the week starts on Monday; a custom range in the picker is still limited to 366 days by date-range.js.
- **P8M-6** Every period report returns EVERY period in the range with 0 where nothing happened (a real zero). The first and last period of a week or month grouping can reach outside the range; only orders inside the range are counted in them.
- **P8M-7** A product in more than one category is counted in each category, so the Categories report has no totals row and its definition says not to add the rows.
- **P8M-8** Returning customers: someone who placed a counted order in the period and had a counted order before the period started (or before the range started, whichever is later). Customers are told apart by account, or by email for guest orders (same as the dashboard).
- **P8M-9** Customer acquisition counts customer profiles created in the period and leaves out staff accounts. Cancellations are counted on the day of cancellation (cancelled_at, else updated_at); return requests on the day created. Payment failures are online (provider) failures only, by the day the payment was created.
- **P8M-10** `report-model.js` was edited in Batch 2 (wording of the counted rule, Refunded and Categories text, two Orders labels, no totals for Categories, staff left out of acquisition). I had not seen its test file: if `npm test` fails there, send me the failure.
- **P8M-11** The page resets the grouping to a sensible default (day, week or month) whenever the dates change; the CSV is built from the rows already loaded, so it always matches what is on screen; demo data is left out unless the box is ticked.
- **P8M-12** No third-party analytics scripts are added (D24); all numbers come from the saved records.

## Phase 8-N: Store Settings
- **P8N-1** One database function pair serves the whole page: `admin_settings_list` and `admin_settings_save` (one permission check, one place for the rules). A save sends only the changed fields of one section and is all-or-nothing.
- **P8N-2** The allow-list lives in the database (`private.admin_setting_rule`) and is mirrored in `settings-model.js`. A key not on the list is refused, so a secret can never be saved through this page. The two lists must be changed together.
- **P8N-3** An empty value removes the setting (the key becomes "not set"). A required key (`store_name`) cannot be emptied. Removing needs the loaded version, like any other change (D35).
- **P8N-4** The Cash on Delivery charge stays on the Shipping page (`admin_cod_charge_save`): one place only, no duplicate system. Settings only holds the COD staff-confirmation switch and hours.
- **P8N-5** Integrations are guidance only. The browser cannot read Edge Function secrets, so the page never says "set" or "missing": it names the secrets, where to put them and how to check. No secret value is stored or shown anywhere.
- **P8N-6** Currency, language, time zone, tax (GST), order-number format, low-stock levels, shipping and announcement messages are shown read-only with the reason and where each is edited. Order-number format is not editable because changing it later could create duplicate numbers. No setting was added for email or notification preferences because no existing code would read it (no fake switches).
- **P8N-7** `seller_state` must be an official state name (the database keeps the official spelling), because GST type depends on it.
- **P8N-8** `seo_default_title`, `seo_default_description`, `seo_share_image_url` and `logo_url` are stored now; the pages that read them come with Phase 9 (SEO) and later storefront work. The Settings page says so.
- **P8N-9** Private values shown on the page are non-secret technical values only (a switch and two time limits). The audit log records private settings by key and version, never the value (t20 checks this).
- **P8N-10** Each section saves on its own. After a save the page reloads the stored versions; on CONFLICT_VERSION it explains and offers "Reload settings" (no silent overwrite).

## Phase 9 decisions (11 Nov 2026)

- **P9-1** SEO tags are added by a Netlify Edge Function that calls ONE read-only database function with the public (anon) key. Only published rows can come out; t21 proves drafts, archived and future-scheduled rows never do.
- **P9-2** `sitemap.xml` comes from the same kind of function (`seo_sitemap_urls()`), not from a file built at deploy time, so new products appear without a rebuild.
- **P9-3** Images: product pictures from bucket `product-images`; category, collection and article pictures from `content-images` (assumption from P2-4, unchecked).
- **P9-4** `check:launch` fails the launch build while demo data, TEMPLATE text, placeholder pages or the components-test page remain. Brand file paths are ASSUMED: `public/brand/logo.svg`, `public/brand/og-default.jpg`, `public/apple-touch-icon.png`; the check fails until they exist.
- **P9-5** `check:headers` reads the text of `dist/_headers`. It proves the header text is right, NOT that a browser accepts the policy: the CSP still needs the real-browser check in the launch checklist.
- **P9-6** t22 tests `edge_rate_limit()` itself with its own test buckets and the same numbers as the coupon, guest lookup and contact limits. It does not read the bucket names from the Edge Functions (not seen). Password reset is limited by Supabase Auth, not by us: the value is written down by hand in the launch checklist.
- **P9-7** The browser tests place real test orders, so they skip themselves unless `E2E_ALLOW_ORDERS=yes`. Chrome only and one test at a time, to keep the number of test orders small.
- **P9-8** axe fails the test only for "serious" and "critical" problems; smaller ones are printed. axe is not the whole audit: the manual keyboard and screen-reader pass and Lighthouse stay with the owner.
- **P9-9** `netlify.toml` got a comment only: the edge functions register themselves in their own files.
- **P9-10** Item 013 (a Lighthouse notes file) was dropped; results go into `docs/LAUNCH_CHECKLIST.md`. Item 014a (`playwright.config.js`) and 022 (tests for the pure helpers inside the edge functions) were added.
- **P9-11** Backup and migration documents are written as maps and checklists, not tested recipes. A demo-data removal script was NOT written; the launch checklist says so and asks for a practice run on a copy.
