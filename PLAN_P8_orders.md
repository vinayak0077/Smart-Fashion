<!-- @path: PLAN_P8_orders.md -->
# PLAN P8-D: Orders (Phase 8, fourth module only)

Scope: PART 7 section 4 (orders list, order details page, permitted status changes, tracking, internal notes, cancellation reasons, audit trail). Filters follow PART 3.3 "Admin filter mapping".
NOT in scope: Returns and refunds (next module; the order page only SHOWS related return and refund rows), Payments (manual COD reconciliation belongs there), Customers, and every later module.
Rule kept: an admin button can never mark an order paid. Status moves go through `transition_order` only.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The count is a best estimate.

## Needs from you (before Batch 2)
The migrations that define `orders`, `order_items`, `order_events`, `payments`, `refunds`, `return_requests` and `return_items` (names first: `ls supabase/migrations`), src/adapters/backend/supabase/admin-inventory.js and src/services/admin-inventory-service.js (as the pattern), src/admin/lib/table-state.js. Batch 3 also needs src/admin/components/drawer.js, confirm-dialog.js, stat-card.js and src/admin/pages/products.js.
Open questions I will decide and log: (a) status changes by staff go through one new database function that checks `orders.manage` and then calls `transition_order`; (b) staff cannot move an unpaid online order to confirmed or expired (the payment or the expiry job does that); (c) tracking is manual (D21): carrier, number, optional https link; (d) internal notes are staff-only order events.

## Batch 1 (pure helpers and tests)
- [x] 001 | src/admin/lib/order-model.js | status machine for staff, labels, the 13 admin filters, reason and tracking and note checks
- [x] 002 | tests/unit/order-model.test.js | tests for 001
- [x] 003 | src/admin/lib/orders-csv.js | orders export as safe CSV text
- [x] 004 | tests/unit/orders-csv.test.js | tests for 003

## Batch 2 (data) - needs upload list above
- [x] 005 | supabase/migrations/20261111000500_admin_orders_rpcs.sql | list with filters and counts, one order in full, staff status change, tracking, internal note, mark viewed
- [x] 006 | src/adapters/backend/supabase/admin-orders.js | repository methods
- [x] 007 | src/services/admin-order-service.js | adminOrderService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t10_admin_orders.sql | permissions, allowed and refused moves, tracking, notes, customer cannot see notes

## Batch 3 (pages)
- [x] 010 | admin/orders.html | list page shell
- [x] 011 | src/admin/pages/orders.js | table with search, 13 filters, sort, paging, export CSV
- [x] 012 | admin/order-details.html | details page shell
- [x] 013 | src/admin/pages/order-details.js | whole order view
- [x] 014 | src/admin/components/order-actions.js | status change, tracking and note forms
- [x] 015 | src/admin/components/order-timeline.js | history list
- [x] 016 | src/styles/admin/orders.css | page styles

## Final
- [x] 017 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026)
Plan made. Phase 8-C: database confirmed (owner), page and `npm test` still not reported. Batch 1 starts now.

## Notes (11 Nov 2026, Batch 1 finished)
Batch 1 WRITTEN (001-004). Stand-in runner: 14 checks passed for the 2 new test files, NOT real `npm test` (expect 62 files if 8-C is 60). Choices to log: staff cannot confirm or expire an unpaid online order; cancelling needs a reason of 5 to 500 characters; tracking link must be https; notes up to 1000 characters. For Batch 2 I still need: the migrations that define orders, order_items, order_events, payments, refunds, return_requests, return_items (`ls supabase/migrations` first), admin-inventory.js, admin-inventory-service.js, table-state.js.

## Notes (11 Nov 2026, Batch 2 part)
005-008 WRITTEN, NOT run (node syntax check only for JS; SQL not run). RUN supabase/migrations/20261111000500_admin_orders_rpcs.sql in the Supabase SQL Editor and tell me any error. 009 (t10 test) waits for: supabase/tests/db/t09_admin_inventory.sql (I need your test pattern for staff users) and src/adapters/backend/supabase/admin-catalog-errors.js (to confirm error words map).
Choices to log: staff status change = admin_order_change_status then transition_order; an order in pending_payment can only be cancelled by staff; staff can never set expired; tracking creates a customer-visible event holding only courier and number; notes are staff-only events (column orders.internal_note stays unused).

## Notes (11 Nov 2026, Batch 2 finished)
Batch 2 WRITTEN (005-009), NOT run. Error words in the migration match admin-catalog-errors.js ("CODE: text"), checked by reading. t10 has 27 checks; run it after the migration (expect a red error starting "ALL 27 CHECKS PASSED"). Next: Batch 3 (010-016), needs: src/admin/components/drawer.js, confirm-dialog.js, stat-card.js, data-table.js, src/admin/pages/products.js (+ admin/products.html).

## Notes (11 Nov 2026, Batch 3 finished)
Batch 3 WRITTEN (010-016) and notes updated (017). Database check CONFIRMED by owner: migration ran, t10 gave ALL 27 CHECKS PASSED. Pages NOT run in a browser (node syntax check only). Not in plan, no new files added.
<!-- END OF FILE -->
