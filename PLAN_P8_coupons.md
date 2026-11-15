<!-- @path: PLAN_P8_coupons.md -->
# PLAN P8-H: Coupons / Promotions (Phase 8, eighth module only)

Scope: PART 7 section 10 (list, create, edit, disable coupons; percent or fixed amount; minimum order; maximum discount; start and expiry; total and per-customer limits; first-order only; exclude already-discounted items; states active / scheduled / expired / disabled; plain summary of each coupon; usage counts).
NOT in scope: Reviews and every later module; changing `quote_cart` (it stays the only place a discount is calculated); buy-X-get-Y (cut, D09); per-product or per-category coupon eligibility (not modelled, DECISIONS_LOG P1-15; see "Open questions").
Rules kept: the browser only previews, `quote_cart` and `create_order_tx` decide the real discount (D09); every write needs `coupons.manage` and an audit entry; edits use the version check (D35); a coupon that has been used is never deleted, only disabled; every number comes from the database.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL), "// END OF FILE" (TS). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-G: database confirmed (t13 passed). Its Edge Function deploy, `npm test`, lint, lint:tokens and browser checks are NOT reported (owner: "later"). Phase 8-H is a fresh start (no earlier plan).

## Needs from you (before Batch 2)
`ls supabase/migrations` (names first); the migration that creates `coupons` and `coupon_redemptions` (20261031000500_commerce_config.sql and 20261031000600_orders_payments.sql); 20261031001900_quote_cart.sql (to match the coupon rules exactly); src/adapters/backend/supabase/admin-support.js and src/services/admin-support-service.js (as the pattern); src/adapters/backend/supabase/index.js. Batch 3 needs nothing new.
Open questions I will decide and log: (a) the state words are worked out from `is_active`, `starts_at`, `ends_at` and the usage count, not stored; (b) a used coupon cannot be deleted, only disabled; (c) the code cannot be changed once the coupon has been used; (d) per-product / per-category eligibility is NOT built because the table has no such columns (only the "exclude already-discounted items" and "first order only" flags); (e) column names in Batch 1 are my assumption and are matched in Batch 2.

## Batch 1 (pure helpers and tests)
- [x] 001 | src/admin/lib/coupon-model.js | state words, filters, sort fields, type words, form checks, plain summary, overlap warnings
- [x] 002 | tests/unit/coupon-model.test.js | tests for 001
- [x] 003 | src/admin/lib/coupons-csv.js | coupon export as safe CSV text
- [x] 004 | tests/unit/coupons-csv.test.js | tests for 003

## Batch 2 (data) - needs upload list above
- [x] 005 | supabase/migrations/20261111000900_admin_coupons_rpcs.sql | list with filters and counts, one coupon with usage, save (version check), set active, safe delete
- [x] 006 | src/adapters/backend/supabase/admin-coupons.js | repository methods
- [x] 007 | src/services/admin-coupon-service.js | adminCouponService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t14_admin_coupons.sql | permissions, refused steps, version clash, used coupon not deleted, audit rows

## Batch 3 (pages)
- [x] 010 | admin/coupons.html | list page shell
- [x] 011 | src/admin/pages/coupons.js | table with search, filter, sort, paging, export CSV, create and edit drawer
- [x] 012 | src/admin/components/coupon-form.js | the coupon form with the live plain-words summary
- [x] 013 | src/styles/admin/coupons.css | page styles

## Final
- [x] 014 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026)
Batch 1 WRITTEN (001-004). Stand-in runner only, NOT real `npm test`.
Batch 2 DONE (005-009): migration ran and t14 passed (42 checks, owner-reported).
Batch 3 WRITTEN (010-013) and notes updated (014). Pages NOT run in a browser (node syntax check only).
<!-- END OF FILE -->
