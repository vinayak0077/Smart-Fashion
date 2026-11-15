<!-- @path: PLAN_P8_categories-collections-navigation.md -->
# PLAN P8-A: Categories, Collections, Navigation (Phase 8, first module only)

Scope: PART 7 section 8. Categories (max 2 levels), collections (incl. the alias collections new-arrivals, sale, trending, featured), navigation menus. Create, edit, reorder, publish, archive, slug, image, description, SEO, product assignment, safe delete.
NOT in scope: Products, Inventory, Orders and every other Phase 8 module (they get their own plans).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint` and the checks I give you.

## Needs from you
0. NEXT (to finish Batch 2: 012, 013): src/admin/lib/slug.js, category-tree.js, catalog-admin-model.js, navigation-model.js (my Batch 1 files; I need their export names).
1. Before Batch 2: supabase/migrations/20261031000300_catalog.sql, 20261031001000_content.sql, the RLS and grants migrations for them (names only first: `ls supabase/migrations`), src/adapters/backend/supabase/index.js, src/adapters/backend/supabase/admin-staff.js (as the pattern), src/services/admin-staff-service.js, src/admin/lib/nav-config.js.
2. Before Batch 3: src/admin/pages/staff.js, admin/staff.html, src/admin/components/data-table.js, drawer.js, confirm-dialog.js, src/admin/lib/edit-conflict.js.
Open questions I will decide and log (DECISIONS_LOG): (a) reorder is one database function call, not many updates; (b) "archive" hides from the storefront, delete is allowed only when no product uses it; (c) alias collections cannot change their slug.

## Batch 1 (pure helpers and tests, no uploads needed)
- [x] 001 | src/admin/lib/slug.js | make and check slugs
- [x] 002 | tests/unit/slug.test.js | tests for 001
- [x] 003 | src/admin/lib/category-tree.js | build tree, block cycles and a third level, reorder
- [x] 004 | tests/unit/category-tree.test.js | tests for 003
- [x] 005 | src/admin/lib/catalog-admin-model.js | form checks for category and collection, SEO length
- [x] 006 | tests/unit/catalog-admin-model.test.js | tests for 005
- [x] 007 | src/admin/lib/navigation-model.js | menu item checks, link kinds, reorder
- [x] 008 | tests/unit/navigation-model.test.js | tests for 007

## Batch 2 (data) - needs upload list 1
- [x] 009 | supabase/migrations/20261111000100_admin_catalog_rpcs.sql | permission-checked reorder, safe delete, product assignment
- [x] 010 | src/adapters/backend/supabase/admin-categories.js | categories and collections
- [x] 011 | src/adapters/backend/supabase/admin-navigation.js | menus and items
- [x] 012 | src/services/admin-catalog-service.js | adminCatalogService
- [x] 013 | src/services/admin-navigation-service.js | adminNavigationService
- [x] 014 | src/adapters/backend/supabase/index.js (edit) | merge the two repositories
- [x] 015 | supabase/tests/db/t07_admin_catalog.sql | permissions, hierarchy, safe delete

- [x] 024 | src/adapters/backend/supabase/admin-catalog-errors.js | (added) maps database errors for 010 and 011

## Batch 3 (pages) - needs upload list 2
- [x] 016 | admin/categories.html | page shell
- [x] 017 | src/admin/pages/categories.js + src/styles/admin/categories.css | tree, drawer form, reorder, archive, delete
- [x] 018 | admin/collections.html | page shell
- [x] 019 | src/admin/pages/collections.js | table, drawer form, product assignment
- [x] 020 | admin/navigation.html | page shell
- [x] 021 | src/admin/pages/navigation.js + src/styles/admin/navigation.css | menus and items, reorder
- [x] 022 | src/admin/lib/nav-config.js (edit, only if the links are missing) | sidebar links

## Final
- [x] 025 | src/admin/components/sorted-tree.js | (added) two-level list with move up / down, shared by 017 and 021
- [x] 023 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026)
Batch 1 (001-008) written. Stand-in runner in my workspace: 45 checks passed, NOT real `npm test`. Found in the uploaded catalog migration: categories and collections have NO meta_title / meta_description columns (PART 7 section 8 asks for SEO fields), so 009 will add them. Added to Batch 2: 009 also adds a "usage" count function. nav-config.js lacks `collections` in NAV_GROUPS: 022 adds it. Navigation items allow any depth in the database; the admin limits them to 2 levels (P8-A decision).


## Notes (11 Nov 2026, Batch 2 part)
Owner-reported: `npm test` 53 files / 568 tests passed, `lint:tokens` passed (278 files): Batch 1 CONFIRMED. Batch 2 WRITTEN, NOT RUN: 009, 010, 011, 014, 015, 024 (added). 012 and 013 (services) wait for the Batch 1 export names. Node syntax check of the 4 JS files passed; the SQL was never executed (no database here). Choices: 010 and 011 are merged into the `auth` repository like admin-staff (P7-10); categories and collections have no version column, so edits compare `updated_at` (CONFLICT_VERSION); alias collections can neither change slug nor be deleted (trigger); delete is blocked while products, sub-categories or FAQs use a category, and while products are in a collection.

## Notes (11 Nov 2026, Batch 2 finished)
012 and 013 WRITTEN, NOT run (node syntax check only). Batch 2 is complete. Services call `getRepos().auth.<method>` with the exact names in 010/011. Reorder takes ids of one sibling group plus the parent id (null = top level). Alias collections cannot be deleted (service message) or change slug.

## Notes (11 Nov 2026, Batch 3 finished)
Owner-reported: migration run, t07 ALL 24 CHECKS PASSED. Batch 3 (016-022, 025) WRITTEN, NOT run in a browser (node syntax check only). All plan items ticked. Notes files updated (023).
<!-- END OF FILE -->
