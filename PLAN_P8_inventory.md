<!-- @path: PLAN_P8_inventory.md -->
# PLAN P8-C: Inventory (Phase 8, third module only)

Scope: PART 7 section 3 (inventory by product and variant; search by product, SKU, size, colour; stock additions and reductions with a reason; low-stock and out-of-stock views; low-stock thresholds; adjustment history; export report; products with frequent stockouts). Available = on hand minus reserved (D10).
NOT in scope: Orders, returns restock (done by the return flow), and every later module. Product create/edit only sets the opening stock of a NEW size (already done in 8-B).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The count is a best estimate.

## Needs from you (before Batch 2)
supabase/migrations/20261031001800_stock_functions.sql, the migrations that hold the grants/RLS for `inventory` and `inventory_movements`, the product-catalog migration part that defines those tables (names first: `ls supabase/migrations`), src/adapters/backend/supabase/index.js, src/repositories/registry.js, src/repositories/types.js, src/admin/lib/breadcrumbs.js. Batch 3 also needs src/admin/components/drawer.js and src/admin/components/empty-state.js.
Open questions I will decide and log: (a) one database function applies a stock change (add, remove, or set to a counted number) with a required reason and writes the history row in the same step; (b) stock can never go below what is reserved; (c) the history is append-only and cannot be edited; (d) the list shows one row per size (variant) and needs `inventory.view`, changes need `inventory.manage`.

## Batch 1 (pure helpers and tests)
- [x] 001 | src/admin/lib/inventory-model.js | stock change checks (add, remove, set count), reasons, never below reserved, threshold checks, status (out, low, ok), available stock
- [x] 002 | tests/unit/inventory-model.test.js | tests for 001
- [x] 003 | src/admin/lib/inventory-csv.js | inventory report CSV text (same safe cell rules as product-csv.js)
- [x] 004 | tests/unit/inventory-csv.test.js | tests for 003

## Batch 2 (data) - needs upload list above
- [x] 005 | supabase/migrations/20261111000400_admin_inventory_rpcs.sql | permission-checked adjust stock with history row, set threshold, history list, stockout report
- [x] 006 | src/adapters/backend/supabase/admin-inventory.js | list, history, adjust, threshold, report, export rows
- [x] 007 | src/services/admin-inventory-service.js | adminInventoryService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t09_admin_inventory.sql | permissions, adjust, below-reserved refused, history, threshold

## Batch 3 (page)
- [x] 010 | admin/inventory.html | page shell
- [x] 011 | src/admin/pages/inventory.js | table with search, filters (all, low, out), sort, paging, export CSV
- [x] 012 | src/admin/components/inventory-adjust.js | adjust stock and threshold drawer with reason
- [x] 013 | src/admin/components/inventory-history.js | history drawer for one size and the frequent-stockout list
- [x] 014 | src/styles/admin/inventory.css | page styles

## Final
- [x] 015 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above (nav-config already has the Inventory link)

## Notes (11 Nov 2026)
Plan made. Phase 8-B (products) is files-complete; its list page was checked in the browser by the owner, and the edit page saved a product and reloaded (owner screenshot). Create, duplicate, archive/delete and CSV import click-through not reported. Nothing of Phase 8-C is built yet.

## Notes (11 Nov 2026, Batch 1 finished)
Batch 1 WRITTEN (001-004). Stand-in runner (my own mini `vitest` stand-in): 17 checks passed for the 2 new test files, NOT real `npm test` (expect 2 new test files, 60 files total; the tests use `import { describe, it, expect } from 'vitest'`). Choices to log: stock changes are add, remove or set a counted number, each with a reason (`restock, correction, damaged, lost, other`; "other" needs a note); stock can never go below the reserved quantity; a threshold of 0 turns the low-stock warning off; reason keys are the admin's own and the migration (005) must map them to the database movement reasons. For Batch 2 I still need the migration(s) that create `inventory` and `inventory_movements` (columns, the allowed `reason` values, the actor column, grants and RLS): please send the file names from `ls supabase/migrations` and those migration files.
## Notes (11 Nov 2026, Batch 2 finished)
Batch 2 WRITTEN (005-009), NOT run: the migration and t09 need the owner. Syntax check (node) passed for the 3 JS files; the SQL was NOT run (no database in my workspace).
Choices to log: all reads and writes go through database functions (no direct table reads); the admin reason is stored in `inventory_movements.reference_type` as `admin_<key>` and mapped to the ledger reason (restock, lost, other -> adjustment; correction -> correction; damaged -> damage); `p_expected_on_hand` gives a stock-clash check (CONFLICT_VERSION); "frequent stockout" = a ledger row that took a size from above zero to zero, 2 or more in the last 90 days (counted from the ledger running total, so it needs opening ledger rows, which product save writes); the service validates lightly with its own reason list and does NOT import inventory-model.js (I had not got that file back); the CSV text is made by the page (011), so the service gives `exportRows`. ASSUMED, unchecked: `private.catalog_audit(action, entity_type, entity_id, summary)` accepts entity type 'inventory' (t09 check 29 looks at it); `profiles.full_name` is the staff display name; `unwrapCatalog` from admin-catalog-errors.js.
For Batch 3 I still need: src/admin/lib/inventory-model.js, src/admin/lib/inventory-csv.js (my own Batch 1 files, to import them by their real names), src/admin/lib/table-state.js, src/components/form-field.js, src/admin/pages/products.js and admin/products.html (as the pattern for a list page), src/admin/lib/nav-config.js.
Batch 2 CONFIRMED (owner-reported 11 Nov 2026): migration ran with no errors; t09 ALL 29 CHECKS PASSED.

## Notes (11 Nov 2026, Batch 3 and final notes finished)
Batch 3 WRITTEN (010-014) and notes updated (015: ARCHITECTURE section "Phase 8-C", CONTRACTS 8h, DECISIONS_LOG P8C-1 to P8C-11). Node syntax check passed for the 3 page scripts; NOT run in a browser; no raw pixel sizes (CSS checked by search). Phase 8-C (inventory) is files-complete.
<!-- END OF FILE -->
