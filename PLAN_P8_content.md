<!-- @path: PLAN_P8_content.md -->
# PLAN P8-J: Content (Phase 8, tenth module only)

Scope: PART 7 section 9 (homepage sections, articles, content pages, banners, announcement bars) and D14 (Markdown body, rendered then sanitised; no user HTML or JavaScript is ever published). Draft, preview, publish, unpublish, archive; scheduled publishing for articles. Links and images are checked before saving.
Already done earlier and NOT repeated: navigation menus (8-A). NOT in scope: Shipping and every later module; changing how the storefront shows content (home.js, article.js, page.js stay as they are).
Rules kept: the browser never changes content tables directly; every change needs `content.manage` (checked in the database) and writes an audit entry; edits use the version check (D35); only whitelisted section types and fields are saved; the page never builds HTML from typed text (preview goes through the same sanitiser the storefront uses).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-I (Reviews): database confirmed (t15, 32 checks). Its `npm test`, lint, lint:tokens and browser checks are NOT reported (owner: "later"). Phase 8-J is a fresh start (no earlier plan).

## Needs from you (before Batch 2)
supabase/migrations/20261031001000_content.sql, supabase/migrations/20261031001400_rls_support_content.sql, supabase/seed/demo/005_content.sql (real column names and allowed statuses/types), src/services/content-service.js (the storefront renderer I must reuse for preview), src/adapters/backend/supabase/admin-reviews.js and supabase/migrations/20261111001000_admin_reviews_rpcs.sql (my newest pattern), src/adapters/backend/supabase/index.js, src/adapters/storage/admin-product-images.js (image upload pattern). Batch 1 and Batch 3 need nothing new except what the plan lists then.
Open questions I will decide and log: (a) states are draft / published / archived, plus "scheduled" as a published article with a future publish time (worked out, not stored) if the table has `published_at`; (b) homepage section types are only the five the storefront renders: hero, exploring, featured_collection, banner, new_arrivals; (c) body is Markdown only, preview uses the storefront sanitiser; (d) links must be a site path starting with "/" or an https address; images must be an https address or a path in the project's storage; (e) column names in Batch 1 are my assumption and are matched in Batch 2.

## Batch 1 (pure helpers and tests) - COMPLETE (001-006; stand-in runner: 24 tests passed, NOT the real `npm test`)
- [x] 001 | src/admin/lib/content-model.js | state words, allowed moves, link check, image address check, scheduling words, text limits
- [x] 002 | tests/unit/content-model.test.js | tests for 001
- [x] 003 | src/admin/lib/section-model.js | homepage section, banner and announcement bar types, per-type field checks, order words
- [x] 004 | tests/unit/section-model.test.js | tests for 003
- [x] 005 | src/admin/lib/article-model.js | article and content-page form checks (title, slug, summary, body, SEO fields), form to payload
- [x] 006 | tests/unit/article-model.test.js | tests for 005

## Batch 2 (data)
- [x] 007 | supabase/migrations/20261111001100_admin_content_rpcs.sql | list and one item in full, save, change state, reorder, switch on/off, safe delete, for articles, pages, sections, banners, announcement bars
- [x] 008 | src/adapters/backend/supabase/admin-content.js | repository methods
- [x] 009 | src/services/admin-content-service.js | adminContentService
- [x] 010 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 011 | supabase/tests/db/t16_admin_content.sql | permissions, refused moves, version clash, bad types and links refused, audit rows
- [x] 012 | src/adapters/storage/admin-content-images.js | upload one content image (type and size checked) and return its address

## Batch 3 (pages)
- [x] 013 | src/admin/components/markdown-editor.js | Markdown box with safe live preview
- [x] 014 | admin/articles.html | articles list page shell
- [x] 015 | src/admin/pages/articles.js | table with search, filter, sort, paging, drawer, publish / unpublish / archive
- [x] 016 | src/admin/components/article-form.js | article and content-page form (shared)
- [x] 017 | admin/pages.html | content pages list page shell
- [x] 018 | src/admin/pages/pages.js | table and drawer for policy and info pages
- [x] 019 | admin/content.html | homepage content page shell (tabs)
- [x] 020 | src/admin/pages/content.js | tabs: homepage sections (order, on/off), banners, announcement bars
- [x] 021 | src/admin/components/section-form.js | homepage section and banner form
- [x] 022 | src/admin/components/announcement-form.js | announcement bar form
- [x] 023 | src/styles/admin/content.css | page styles

## Added
- [x] 025 | src/adapters/backend/supabase/index.js (edit) (added) | also merge the content image repository into `storage`

## Final
- [x] 024 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026)
007 WRITTEN (migration uses the REAL column names: cover_image_path, cover_alt, image_path, alt_text, link_url, publish_at, featured_rank, kind, is_active, starts_at, ends_at; permission content.manage). NOT run. Items 008-009 must map the Batch 1 model field names to these real names. 008 and 010 WRITTEN (010 done before 009 because index.js was at hand; 009 still open). 009 needs the service pattern and the Batch 1 models.
Batch 1 WRITTEN (001-006). Stand-in runner only (9 + 8 + 7 = 24 tests passed), NOT real `npm test`.
<!-- END OF FILE -->
