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
