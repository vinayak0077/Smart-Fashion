<!-- @path: PLAN_P8_returns.md -->
# PLAN P8-E: Returns and Refunds (Phase 8, fifth module only)

Scope: PART 7 section 5 (returns list, return details page, review and decision, item received with ONE restock, refund through the create-refund Edge Function, internal notes, history). Filters by status and type.
NOT in scope: Payments (manual COD reconciliation belongs there), Customers, Support, and every later module. Exchanges are deferred (D17).
Rules kept: a refund request never becomes a completed refund by a button click: the refund is created only by the `create-refund` Edge Function and shown as done only after the provider result is stored. Restock is credited once per return item (a database index already guards it).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-D: database confirmed (migration + t10 passed). Its `npm test`, lint, lint:tokens and browser check are NOT reported yet (owner: "later"). Phase 8-E starts anyway at the owner's request.

## Needs from you (before Batch 2)
`ls supabase/migrations` (names first), then the migrations that define `return_requests`, `return_items`, `refunds`, the return functions (`return_request_fn`, 20261106000100 or near), `refund_prepare` / `refund_finish` (002900) and the stock functions (20261031001800_stock_functions.sql); supabase/functions/create-refund/index.ts; src/adapters/backend/supabase/functions.js; supabase/tests/db/t10_admin_orders.sql is not needed (I have the pattern). Batch 3 needs nothing new (I have the order pages as the pattern).
Open questions I will decide and log: (a) staff decisions go through one new database function that checks `returns.manage` and moves `return_requests.status` along the allowed steps only; (b) the refund button needs `refunds.manage` and calls `create-refund` with an idempotency key made once per page open; (c) "item received" credits stock once per return item and is refused a second time; (d) internal notes are staff-only history rows.

## Batch 1 (pure helpers and tests)
- [x] 001 | src/admin/lib/return-model.js | status steps, labels, filters, decision and refund amount checks, eligibility words
- [x] 002 | tests/unit/return-model.test.js | tests for 001
- [x] 003 | src/admin/lib/returns-csv.js | returns export as safe CSV text
- [x] 004 | tests/unit/returns-csv.test.js | tests for 003

## Batch 2 (data) - needs upload list above
- [x] 005 | supabase/migrations/20261111000600_admin_returns_rpcs.sql | list with filters and counts, one return in full, decision, item received with one restock, note
- [x] 006 | src/adapters/backend/supabase/admin-returns.js | repository methods
- [x] 007 | src/services/admin-return-service.js | adminReturnService (includes the refund call)
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t11_admin_returns.sql | permissions, allowed and refused steps, one restock only, notes hidden from customers

## Batch 3 (pages)
- [x] 010 | admin/returns.html | list page shell
- [x] 011 | src/admin/pages/returns.js | table with search, filters, sort, paging, export CSV
- [x] 012 | admin/return-details.html | details page shell
- [x] 013 | src/admin/pages/return-details.js | whole request view
- [x] 014 | src/admin/components/return-actions.js | decision, item received, refund and note forms
- [x] 015 | src/styles/admin/returns.css | page styles

## Final
- [x] 016 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026, Batch 1 finished)
Batch 1 WRITTEN (001-004). Stand-in runner: 16 tests passed for the 2 new test files, NOT real `npm test` (expect 64 files if 8-D is 62). Choices to log: staff can move a request only along the review steps (submitted, under review, approved, rejected, item received, closed); staff can never set refund_processing or refunded by hand (the refund function does); rejecting needs a reason of 5 to 500 characters; "item received" is for approved RETURNS only; a refund needs an approved request (or a received return) and money still refundable. ASSUMED, to check against the migrations in Batch 2: the status names and the column names request_type, status, reason_code, requested_amount_minor, approved_amount_minor, item_count.

## Notes (11 Nov 2026, Batch 2 part)
005-008 WRITTEN, NOT run (node syntax check only for JS; SQL not run, no database here). RUN supabase/migrations/20261111000600_admin_returns_rpcs.sql in the Supabase SQL Editor and tell me any error. 009 (t11 test) waits for: supabase/tests/db/t10_admin_orders.sql (I need your test pattern for staff users; it was not in my uploads).
Findings from the migrations: return_requests has NO amount columns, so the list works out requested_amount_minor (sum of unit price x quantity of the return items) and approved_amount_minor (sum of non-failed refunds linked to the request). Nothing set return status refund_processing before a refund, and refund_finish only moves refund_processing to refunded: so admin_return_refund_begin sets it first, and admin_return_refund_abort undoes it if the refund never started. A refund is created only by the create-refund Edge Function (called from admin-returns.js). refund_prepare supports ONLINE paid payments only: cash on delivery refunds stay for the Payments module.
Choices to log: status buttons are the review steps only (under_review, approved, rejected, closed); item received has its own function that needs the condition of every item and credits stock once per good or unopened item (damaged and not-as-described items are marked received but not restocked); the customer gets only a return_update email (no staff text); notes and decisions are staff-only order events; approving a cancellation request does NOT cancel the order (staff cancel it on the order page); evidence photos are not shown yet (private bucket, no signed link code); create-refund does not update a refund that Razorpay finishes later (known gap in its own header).

## Notes (11 Nov 2026, Batch 2 finished)
Owner-reported: migration 20261111000600 ran with no errors. 009 WRITTEN, NOT run: supabase/tests/db/t11_admin_returns.sql (42 checks). RUN it in the Supabase SQL Editor; expect a red error starting "ALL 42 CHECKS PASSED". GUESSES to check if it fails: the columns it inserts (orders, order_items.variant_id, return_requests, return_items), that order_events accepts the event types return_decision, return_note, return_refund_begin, return_refund_abort, return_received, and that inventory_movements.reference_id holds the return item id (checks 24, 26, 27, 29).
## Notes (11 Nov 2026, Batch 3 finished)
Owner-reported: t11 gave "ALL 42 CHECKS PASSED", so the returns database layer is confirmed. 010-015 WRITTEN, NOT run in a browser (node syntax check on the 3 JS files; CSS checked for raw hex and px). Pages: admin/returns.html + src/admin/pages/returns.js (count cards, search, status and type filters, sort, paging, Export CSV), admin/return-details.html + src/admin/pages/return-details.js (request, items, payments and refunds, customer, history), src/admin/components/return-actions.js (review buttons, item received with a condition per item, refund form, staff note), src/styles/admin/returns.css.
Refund safety on the page: one idempotency key per attempt; after a NETWORK error the SAME key is resent; no button sets refund_processing or refunded. COD and unpaid orders show a hint instead of the refund form.
ASSUMED, to check in the browser: (a) the nav-config permission keys for the pages "admin-returns" and "admin-return-details" (not seen; an unknown page may need staff.manage); (b) the customer comment column (the page tries customer_comment, comment, comments, details and hides the block if none exists); (c) confirmAction stays open and shows the error when onConfirm throws; (d) createFormField accepts inputmode "decimal"; (e) the data-table select filters use the keys "status" and "type".
<!-- END OF FILE -->
