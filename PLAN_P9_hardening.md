<!-- @path: PLAN_P9_hardening.md -->
# PLAN P9: Hardening and launch readiness (Phase 9)

Scope: PART 4 PHASE 9 only. READ: 3.8 (SEO), 3.11, 3.12, PART 6 sections 11-14.
Rules kept: no fake success; nothing is called "passed" unless run; secrets never in code; only new files, existing files are changed only where marked "(edit)" and only after you upload them.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), HTML comment (HTML/MD notes have none), "-- END OF FILE" (SQL).
Honest limit: no browser, database, Netlify or Supabase in my workspace. Files count as "written", not "passed", until you run the commands I give you. The count is a best estimate.

## Resume note
Fresh start (11 Nov 2026). Started while the Phase 8 ACCEPT (PART 7 section 22, end to end in a browser) and the browser checks 8-D to 8-N are still OPEN (you chose "later"). Phase 8-J t16 PASSED ("ALL 69 CHECKS PASSED", owner-reported 11 Nov 2026).

## Needs from you (before Batch 2)
vite.config.js, netlify.toml, scripts/hosting.mjs, routes.config.js, package.json, and `ls supabase/migrations` (names only). Decisions I will log: (a) SEO tags are injected by a Netlify Edge Function reading ONE read-only database function (anon, published rows only); (b) sitemap.xml comes from the same function; (c) a `check:launch` script fails the launch build while demo data, TEMPLATE text, placeholder pages or the components-test page remain.

## Batch 1 (SEO pure code) - items 001-002 WRITTEN (stand-in runner: 16 tests passed, NOT the real `npm test`; expect 84 files)
- [x] 001 | src/core/seo-tags.js | builds title, description, canonical, Open Graph, JSON-LD (Product, BreadcrumbList, Article, Organization) and safe head HTML
- [x] 002 | tests/unit/seo-tags.test.js | tests for 001
- [x] 003 | supabase/migrations/20261111001600_seo_public_reads.sql | `seo_page_data(kind, slug)` and `seo_sitemap_urls()`, read only, published rows only, anon allowed
- [x] 004 | supabase/tests/db/t21_seo_reads.sql | drafts, archived, future-scheduled rows never returned; no private fields
- [x] 005 | netlify/edge-functions/seo-inject.js | adds the tags to product, category, collection, article and page HTML
- [x] 006 | netlify/edge-functions/sitemap.js | sitemap.xml from `seo_sitemap_urls()`
- [x] 007 | netlify.toml (edit) | register the two edge functions

## Batch 2 (launch checks and hardening)
- [x] 008 | scripts/check-launch.mjs | fails while demo data flag, TEMPLATE text, placeholder pages, components-test.html, missing brand files remain
- [x] 009 | tests/unit/check-launch.test.js | tests for 008
- [x] 010 | scripts/audit-headers.mjs | reads dist/_headers and checks CSP, nosniff, referrer, permissions, admin rule
- [x] 011 | tests/unit/audit-headers.test.js | tests for 010
- [x] 012 | supabase/tests/db/t22_rate_limits.sql | coupon, guest lookup, contact, password reset limits refuse after the limit
- [x] 013 | WITHDRAWN, not built (src/core/lighthouse-notes.md?: Lighthouse and axe are run by you; results recorded in LAUNCH_CHECKLIST.md)

## Batch 3 (end-to-end tests)
- [x] 014 | tests/e2e/purchase.spec.js | Playwright: browse, add to cart, checkout COD (test data)
- [x] 015 | tests/e2e/return.spec.js | Playwright: return path
- [x] 016 | tests/e2e/a11y.spec.js | Playwright with axe on main pages (@axe-core/playwright installed by owner, 11 Nov 2026)

## Batch 4 (documents)
- [x] 017 | README.md | full setup and troubleshooting
- [x] 018 | docs/BACKUP_RESTORE.md | how to restore database and storage
- [x] 019 | docs/MIGRATION_GUIDE.md | switching backend, auth, storage or payment provider, with a file map
- [x] 020 | docs/LAUNCH_CHECKLIST.md | live Razorpay keys, SMTP, policy pages, GST, demo data absent, unverified list
- [x] 021 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026)
Batch 4 COMPLETE (017-021). ALL ITEMS TICKED (11 Nov 2026).
Batch 3 PART written (014, 014a, 015), NOT run. Batch 3 COMPLETE (014-016). 016 written, NOT run.
Batch 2 COMPLETE (008-013). 012 written, NOT run: expect "ALL 38 CHECKS PASSED". Password reset limit belongs to Supabase Auth (not testable in SQL): record it in 020.
Resume (11 Nov 2026, second session): items 001-011 and 022 taken as done from PROGRESS.md (their files were not re-uploaded); nothing re-written.
Item 013 is withdrawn (Lighthouse and axe results are recorded by you in 020).
- [x] 014a | playwright.config.js | (added) Playwright settings: chromium, tests/e2e, dev server or E2E_BASE_URL
- [x] 022 | tests/unit/seo-inject.test.js | (added) tests for the pure helpers inside 005 and 006: path reading, picture address, head replacement, sitemap XML
