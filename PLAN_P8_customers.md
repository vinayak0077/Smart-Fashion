<!-- @path: PLAN_P8_customers.md -->
# PLAN P8-F: Customers (Phase 8, sixth module only)

Scope: PART 7 section 6 (customer directory, customer details page: name, email, registration date, account status, order count and history, lifetime value from eligible orders, saved addresses, support requests, return history, staff notes; edit permitted fields; safe account status change; audit log; export CSV).
NOT in scope: Support inbox (next module), impersonation (never built), Coupons and every later module.
Rules kept: no passwords or auth secrets are ever read or shown; sensitive actions need `customers.manage`, a reason, and an audit entry; every number comes from the database.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-E and 8-D: database confirmed (t10, t11 passed). Their `npm test`, lint, lint:tokens and browser checks are NOT reported (owner: "later"). Phase 8-F starts anyway at the owner's request.

## Needs from you (before Batch 2)
`ls supabase/migrations` (names first), then the migration `000400_customers` (profiles, addresses, account_deletion_requests); the migrations that create staff roles and permissions (the one that lists `customers.view`, `customers.manage`); the audit trigger/helper migration (002200_audit_triggers.sql); supabase/functions/admin-staff-actions/index.ts (to see how a login is disabled); src/adapters/backend/supabase/admin-orders.js (as the pattern); src/adapters/backend/supabase/index.js. Batch 3 needs nothing new.
Open questions I will decide and log: (a) how "disabled" works (a status column on `profiles` plus, if the server function can, a login block); (b) staff may edit only name and phone, never email; (c) lifetime value counts paid or delivered orders minus refunds; (d) notes are staff-only rows.

## Batch 1 (pure helpers and tests)
- [x] 001 | src/admin/lib/customer-model.js | status words, filters, sort fields, status-change and note checks, profile edit checks
- [x] 002 | tests/unit/customer-model.test.js | tests for 001
- [x] 003 | src/admin/lib/customers-csv.js | customer export as safe CSV text
- [x] 004 | tests/unit/customers-csv.test.js | tests for 003

## Batch 2 (data) - needs upload list above
- [x] 005 | supabase/migrations/20261111000700_admin_customers_rpcs.sql | list with filters and counts, one customer in full, status change, profile edit, note
- [x] 006 | src/adapters/backend/supabase/admin-customers.js | repository methods
- [x] 007 | src/services/admin-customer-service.js | adminCustomerService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t12_admin_customers.sql | permissions, refused steps, no secrets exposed, audit rows

## Batch 3 (pages)
- [x] 010 | admin/customers.html | list page shell
- [x] 011 | src/admin/pages/customers.js | table with search, filters, sort, paging, export CSV
- [x] 012 | admin/customer-details.html | details page shell
- [x] 013 | src/admin/pages/customer-details.js | whole customer view
- [x] 014 | src/admin/components/customer-actions.js | edit, status change and note forms
- [x] 015 | src/styles/admin/customers.css | page styles

## Final
- [x] 016 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026, Batch 1 finished)
Batch 1 WRITTEN (001-004). Stand-in runner: 21 tests passed for the 2 new test files (14 + 7), NOT real `npm test` (expect 66 files if 8-E is 64). Choices to log: account status words active, restricted, disabled; staff move an account only between these; restricting or disabling needs a reason of 5 to 500 characters; staff may edit only name and phone (never email); the CSV guards names against spreadsheet formulas and shows dates as India dates. ASSUMED, to check against the migrations in Batch 2: the status words, and the row fields name, email, phone, created_at, account_status, order_count, lifetime_value_minor, last_order_at, deletion_requested, has_open_return, has_open_ticket.
- [x] 017 | supabase/functions/admin-customer-actions/index.ts | status change plus login block (added)

## Notes (11 Nov 2026, Batch 2 finished)
Batch 2 WRITTEN (005-009, plus 017 added). NOT run: no database, Supabase or Deno in my workspace (node syntax check only for the JS files). RUN supabase/migrations/20261111000700_admin_customers_rpcs.sql in the Supabase SQL Editor and tell me any error; then RUN supabase/tests/db/t12_admin_customers.sql (expect a red error starting "ALL 32 CHECKS PASSED"); then deploy: supabase functions deploy admin-customer-actions --use-api.
What the migration does: adds profiles.account_status (active, restricted, disabled) with reason, changed-at and changed-by; a guard trigger so a customer can never change their own status; table customer_events (staff-only, append-only: notes, status changes, profile edits); functions admin_customers_list, admin_customer_get, admin_customer_update_profile, admin_customer_add_note (browser, permission-checked) and admin_customer_set_status_for (service role only, called by the Edge Function).
Choices to log: lifetime value = total of eligible orders (not pending, awaiting confirmation, cancelled or expired; and paid, partly refunded, refunded or delivered) minus processed refunds; order count ignores pending_payment and expired orders; a guest's orders (no account) are not on any customer; staff cannot disable a staff account, nor change their own; disabled = login banned through the Edge Function (undone if the ban fails), restricted = a flag only (it does not yet stop ordering: needs a change to create_order_tx); notes, edits and status changes are staff-only history rows plus audit rows with no free text or contact details; staff edit only name and phone.
ASSUMED, check if t12 fails: auth.users accepts the minimal insert in the test; staff_members.display_name exists; audit_log accepts entity types profiles and customer_notes and actions insert/update; AppError code 'VALIDATION_FAILED' is the only code I used in the Edge Function; the Edge Function error body shape (admin-customers.js); table customer_events may need adding to scripts/check-rls-coverage.mjs if you run it.

## Notes (11 Nov 2026, Batch 2 confirmed)
Owner-reported: after one fix (array_append bug in admin_customer_update_profile, re-run of migration 20261111000700), t12 gave "ALL 32 CHECKS PASSED". So the customers database layer is confirmed. Edge Function admin-customer-actions: deploy NOT reported, not run. 005-009 and 017 stay ticked. ARCHITECTURE.md, CONTRACTS.md (8k) and DECISIONS_LOG.md (P8F-1 to P8F-12) already cover Batches 1-2; item 016 will add Batch 3.

## Notes (11 Nov 2026, Batch 3 finished)
Batch 3 WRITTEN (010-015). Syntax-checked with node only; NOT run in a browser. Choices logged: P8F-13 to P8F-15. Notes files updated (016).
<!-- END OF FILE -->
