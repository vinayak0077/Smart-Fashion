<!-- @path: PLAN_P8_products.md -->
# PLAN P8-B: Products (Phase 8, second module only)

Scope: PART 7 section 2 (product listing, create/edit with a multi-section form, variants, image pipeline, bulk actions, CSV import with preview, duplicate, archive, restore, safe delete, scheduled publishing, optimistic locking D35).
NOT in scope: Inventory screens (stock movements, adjustments: next module; the product form only sets the opening stock of a variant), Orders and every later module. Per-product featured/trending/new flags are cut (D15): use collections.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The item count is a best estimate and may change after I see your tables.

## Needs from you (before Batch 1 is complete; Batch 1 itself needs only the first two)
1. DONE (seen): catalog migration, breadcrumbs.js, csv.ts, csv-import-validate/index.ts. NEXT: upload list 2 (below), for Batch 2.
2. Before Batch 2: `ls supabase/migrations` (names only), the RLS and grants migrations that cover products, variants, images and inventory, supabase/migrations/20261031001800_stock_functions.sql (how stock rows work), src/adapters/backend/supabase/admin-categories.js (my pattern), src/adapters/storage/ (the upload adapter, names first: `ls src/adapters/storage`), the storage buckets migration (product-images policy).
3. Before Batch 3: src/admin/components/data-table.js is already seen; also needed: src/admin/lib/table-state.js (to read the query shape), src/components/form-field.js, src/components/modal.js, src/core/errors.js (AppError fields).
Open questions I will decide and log (DECISIONS_LOG): (a) one database function saves a product and all its variants and images in one step with a version check (all or nothing); (b) delete is allowed only when the product has no order history, otherwise it is archived (soft delete); (c) CSV import commits only if every row is valid, otherwise it commits nothing and lists the problems; (d) images are uploaded one by one to the product-images bucket, the product saves the paths and alt text.

## Batch 1 (pure helpers and tests)
- [x] 001 | src/admin/lib/product-model.js | form checks: name, slug, prices, sale price below regular, sale dates, SEO length, status and publish_at
- [x] 002 | tests/unit/product-model.test.js | tests for 001
- [x] 003 | src/admin/lib/variant-model.js | size and colour matrix, variant SKU and price checks, no negative stock, duplicate detection
- [x] 004 | tests/unit/variant-model.test.js | tests for 003
- [x] 005 | src/admin/lib/product-images-model.js | image limits, type and size checks, ordering, alt text
- [x] 006 | tests/unit/product-images-model.test.js | tests for 005
- [x] 007 | src/admin/lib/product-bulk.js | bulk action checks and price/discount change maths (in paise)
- [x] 008 | tests/unit/product-bulk.test.js | tests for 007
- [x] 009 | src/admin/lib/product-csv.js | (changed) CSV template and export text, file size and row-count checks, preview table rows; the real row validation is the existing Edge Function csv-import-validate (P1-50)
- [x] 010 | tests/unit/product-csv.test.js | tests for 009

## Batch 2 (data) - needs upload list 2
- [x] 011 | supabase/migrations/20261111000200_admin_product_rpcs.sql | permission-checked save product with variants and images (version check), duplicate, archive, restore, safe delete, bulk actions, CSV import commit
- [x] 012 | src/adapters/backend/supabase/admin-products.js | list, get, save, duplicate, archive, restore, delete, bulk, import
- [x] 013 | src/adapters/storage/admin-product-images.js | upload, remove, signed preview for product images
- [x] 014 | src/services/admin-product-service.js | adminProductService
- [x] 015 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 016 | supabase/tests/db/t08_admin_products.sql | permissions, version conflict, safe delete, bulk, import

- [x] 032 | supabase/migrations/20261111000300_admin_product_import.sql | (added) CSV import commit: checks every row against the database, all rows or none

## Batch 3 (list page) - needs upload list 3
- [x] 017 | admin/products.html | page shell
- [x] 018 | src/admin/pages/products.js | list with search, filters, sort, paging, bulk bar, export CSV
- [x] 019 | src/admin/components/product-import.js | CSV import drawer with preview and error list
- [x] 020 | src/styles/admin/products.css | list and import styles
- [x] 033 | src/admin/lib/download-text.js | (added) saves the CSV template and export as a file
- [x] 012 and 014 | (edited again, Batch 3) previewAdminProductImport in the adapter, previewImport in the service

## Batch 4 (create and edit pages)
- [x] 021 | admin/product-create.html | page shell
- [x] 022 | admin/product-edit.html | page shell
- [x] 023 | src/admin/pages/product-form.js | shared page script: load, sections, save, conflict message, duplicate, archive, restore, delete
- [x] 024 | src/admin/components/product-form-basics.js | name, slug, descriptions, category, collections, status, schedule
- [x] 025 | src/admin/components/product-form-pricing.js | prices, sale price and dates, tax class, weight
- [x] 026 | src/admin/components/product-form-variants.js | sizes, colours, variant table with SKU, price, opening stock
- [x] 027 | src/admin/components/product-form-images.js | upload, preview, reorder, alt text, remove
- [x] 028 | src/admin/components/product-form-details.js | material, fabric, fit, care, size guide, FAQs, SEO, related products
- [x] 029 | src/styles/admin/product-form.css | form layout and section styles

## Final
- [x] 030 | src/admin/lib/nav-config.js (edit, only if needed) | NOT NEEDED: the pages were already in PAGE_PERMISSIONS and the sidebar
- [x] 031 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026)
Plan made. Phase 8-A (categories, collections, navigation) was checked in the browser by the owner for the page loads (screenshots); its add/edit/archive/delete click-through and `npm run lint` output were not reported. Nothing of Phase 8-B is built yet.

## Notes (11 Nov 2026, Batch 1 part)
001-008 WRITTEN. Stand-in runner in my workspace: 38 checks passed, NOT real `npm test` (expect 4 new test files, 57 files total). Found: the catalog migration keeps stock outside the variant row (inventory tables), so the form's "opening stock" is only a starting quantity for NEW variants (written by the save function in 011). The Edge Function csv-import-validate already exists, so 009 only builds the template, export and file checks. A published product needs a tax class (database CHECK), so the form requires one. Product versions use the `version` column (D35). Images: 3 WebP widths, alt text required, at most 12 pictures (my limit, to be logged).

## Notes (11 Nov 2026, Batch 1 finished)
009 and 010 WRITTEN. Batch 1 complete (001-010). Stand-in runner: 49 checks passed for the 5 new test files, NOT real `npm test` (expect 5 new test files, 58 files total). CSV format (from csv.ts): one row per variant; required columns product_slug, product_name, category_slug, base_price, color, size, sku, on_hand; optional description, sale_price, sale_start, sale_end (dates YYYY-MM-DD), tax_class, fit, status. Choices for 011-016: the import creates NEW products only (an existing slug or SKU is refused; changes are made in the form); the page runs csv-import-validate first, then sends ALL rows (rowsFromCsv) to the commit function, which checks categories, tax class codes, slugs and SKUs again and commits all rows or none; the export shape is documented in product-csv.js (exportCsv) and the adapter in 012 must return that shape.

## Notes (11 Nov 2026, Batch 2 part)
011, 012, 013, 015, 032 WRITTEN, NOT run (no database or browser in my workspace; node syntax check only for the JS files). 011 and 032 are two migrations: run 20261111000200 first, then 20261111000300. Save payload layout is in the header of 011. Choices to log: images are shared by duplicates (files deleted only when no row uses them, the service deletes them after a successful save); a removed variant is erased if nothing refers to it, otherwise retired and its SKU renamed; product delete is hard when nothing refers to it, soft (hidden, slug freed) when the stock ledger does, refused with order history; restore gives a draft; the import needs a sale price to have both dates; the list shows no stock (inventory view rights not checked). Picture methods are merged into the `storage` repository, product methods into `auth` (015). Remaining in Batch 2: 014 (service), 016 (t08 test). 014 needs src/services/admin-catalog-service.js, src/repositories/registry.js and src/repositories/types.js.

## Notes (11 Nov 2026, Batch 2 finished)
Batch 2 COMPLETE (011-016, 032). Owner-reported: migrations 20261111000200 and 20261111000300 ran with no errors (before the small change below). Changed after that: 011 got one more bulk action, `set_category` (the page's "Change category" = the product ends up in only that category); the file is safe to re-run, so RUN 20261111000200 again. 014 smoke-tested with stand-in repositories and the real model files (12 checks passed; slug.js and audit-model.js were stubs, NOT real `npm test`). t08 (016) NOT run: expect a red error starting "ALL 31 CHECKS PASSED". Service notes: bulk action keys are those of product-bulk.js, translated to the database actions (unpublish -> draft, price_percent -> price_change, discount_percent -> set_sale, clear_discount -> clear_sale); `previewImport` (calls the Edge Function csv-import-validate) is NOT in 014 yet and will be added with the import drawer in Batch 3 (needs src/adapters/backend/supabase/functions.js and src/services/ files that call Edge Functions). Batch 3 needs: src/admin/lib/table-state.js, src/components/form-field.js, src/components/modal.js, src/core/errors.js, src/adapters/backend/supabase/functions.js, admin/categories.html and src/admin/pages/categories.js (page pattern).

## Notes (11 Nov 2026, Batch 3 finished)
Batch 3 WRITTEN (017-020, 033 added). 012 and 014 edited again: the CSV check (`previewImport`) now exists in the service and adapter. Node syntax check only; NOT run in a browser, NOT real `npm test`/`npm run lint`. ASSUMPTION to verify: the request body for the Edge Function csv-import-validate is `{ csv: text }` (one line in 012). The list sorts by name, price, status or updated date; the "Scheduled" filter shows published products with a future publish time. Bulk actions show a preview and skip products the action cannot touch; Delete is all or nothing. Choices to log: the page sends only the products the action can change; "Open" replaces "Edit" for people without catalog.manage.

## Notes (11 Nov 2026, Batch 4 finished)
Batch 4 WRITTEN (021-029); 030 not needed; 031 done (ARCHITECTURE, CONTRACTS, DECISIONS_LOG, PROGRESS cover all Phase 8-B files). Owner confirmed the list page checks. Node syntax check only; NOT run in a browser, NOT real `npm test` / `npm run lint`. Phase 8-B is FILES COMPLETE, not yet browser-checked on the create and edit pages.
<!-- END OF FILE -->
