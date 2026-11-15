<!-- @path: PLAN_P8_payments.md -->
# PLAN P8-L: Payments (Phase 8, twelfth module only)

Scope: PART 7 section 13: a payments page (order reference, payment reference, provider, amount and currency, payment status, refund status, timestamps, failure or reconciliation information), investigate failed payments, view refund records, a manual Cash on Delivery reconciliation, an exportable financial summary with a clear date range and plain definitions. NOT in scope: Analytics/Reports and Settings (next modules), creating refunds (already in Returns, 8-E).
Rules kept: the browser never changes payment tables directly; every change needs a permission checked in the database (`payments.view` to read, `payments.reconcile` to change) and writes an audit entry; edits use the version check (D35); payment status comes only from the provider's verified answers and webhooks (stored in `payment_events`), staff can only reconcile Cash on Delivery and add private notes; no card data or secrets are ever shown or stored; money is shown in rupees from paise; revenue definitions are written next to the numbers.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run the SQL, `npm test`, `npm run lint` and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-K (Shipping) is complete: t17 passed (47 checks) and `npm test` passed (77 files / 797 tests), owner-reported; browser checks postponed. Phase 8-L is a fresh start.

## Needs from you (before Batch 2)
supabase/migrations/20261031000600_orders_payments.sql, supabase/migrations/20261031000700_returns_refunds.sql, supabase/migrations/20261031002900_refund_functions.sql, the migration with security rules and grants for payments (run `ls supabase/migrations` if unsure which), supabase/migrations/20261111000900_admin_coupons_rpcs.sql, supabase/migrations/20261111001200_admin_shipping_rpcs.sql (newest pattern), src/adapters/backend/supabase/admin-shipping.js, src/services/admin-shipping-service.js, src/adapters/backend/supabase/index.js, supabase/tests/db/t17_admin_shipping.sql. Batch 1 needs nothing.
Open questions I will decide and log: (a) staff may only reconcile Cash on Delivery (mark cash collected or not collected) and add private notes: online payment status is never changed by hand; (b) the financial summary counts only finished money (online captured + Cash on Delivery collected) minus finished refunds, for a chosen date range; (c) Batch 1 column names are my assumption and are matched in Batch 2.

## Batch 1 (pure helpers and tests) - COMPLETE (001-004; stand-in runner: 21 tests passed, NOT the real `npm test`)
- [x] 001 | src/admin/lib/payment-model.js | status words and colours, filters, refund wording, failure wording, reconcile rules, note check, summary definitions
- [x] 002 | tests/unit/payment-model.test.js | tests for 001
- [x] 003 | src/admin/lib/payments-csv.js | CSV export of payments (safe against spreadsheet formulas)
- [x] 004 | tests/unit/payments-csv.test.js | tests for 003

## Batch 2 (data) - COMPLETE (005-009; written, NOT run: migration, t18 and real `npm test` still to be run by the owner)
- [x] 005 | supabase/migrations/20261111001300_admin_payments_rpcs.sql | list with counts, one payment in full (events, refunds), reconcile Cash on Delivery, add note, financial summary for a date range
- [x] 006 | src/adapters/backend/supabase/admin-payments.js | repository methods
- [x] 007 | src/services/admin-payment-service.js | adminPaymentService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository (found already merged in the uploaded index.js, no change needed)
- [x] 009 | supabase/tests/db/t18_admin_payments.sql | permissions, version clash, bad values refused, online status cannot be changed, audit rows

## Batch 3 (pages) - COMPLETE (010-013; written, NOT run in a browser)
- [x] 010 | admin/payments.html | page shell
- [x] 011 | src/admin/pages/payments.js | summary with date range, count cards, list, search, filters, sort, paging, Export CSV, details drawer
- [x] 012 | src/admin/components/payment-actions.js | reconcile and note buttons in the drawer
- [x] 013 | src/styles/admin/payments.css | page styles

## Final - DONE
- [x] 014 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above
## Notes (11 Nov 2026)
Batch 1 WRITTEN (001-004). Stand-in runner only (16 + 5 = 21 tests passed), NOT real `npm test` (expect 79 files). Column names in the models (order_number, provider, method, status, amount_minor, currency, refunded_minor, provider_payment_id, provider_order_id, failure_code, failure_reason, staff_note, created_at, paid_at / captured_at / collected_at) and the status words (pending, awaiting_confirmation, confirmed, authorized, captured, failed, cancelled, refunded, partially_refunded) are ASSUMED and get matched in Batch 2.
Batch 2 (11 Nov 2026, resume): 005, 006, 007 and 008 were found in the owner upload, each complete with its END OF FILE marker (ticked). 009 (t18, 34 checks) written now. REAL payments.status values (migration 20261031000600): created, pending, paid, failed. The Batch 1 status words were wrong; src/admin/lib/payment-model.js was edited (added `created` to the labels, the warning colour and the Cash on Delivery open states; nothing removed). Refunds columns used by 005 (payment_id, status 'processed'/'pending'/'processing'/'failed', amount_minor, reason, provider_refund_id, failure_reason, return_request_id, processed_at) are unseen and get checked by t18.
<!-- END OF FILE -->
