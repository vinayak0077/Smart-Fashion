# PLAN P1-A: quote_cart pricing function and stock reserve / release / convert functions
(Phase 1, step 3, PART A only)

Scope: `quote_cart` (PART 3.4) and `reserve_stock`, `release_stock`, `convert_stock` (D10, PART 3.4 "Stock tables").
NOT in scope (step 3 part B and later): create_order_tx, transition_order, review check, rating trigger, audit triggers,
expiry job and lazy release, order/invoice number sequences, profile-on-signup trigger, Edge Functions, demo seed, full DB tests.
Item 001 is a small prerequisite (rate limiting so quote_cart can be exposed to visitors without letting anyone guess coupon codes).
Item 004 is a one-off manual check you run yourself; it changes nothing permanently.
Marker for finished files: "-- END OF FILE".

## Batch 1
- [x] 001 | supabase/migrations/20261031001700_rate_limit_helper.sql | private rate-limit helper used by quote_cart for coupon checks
- [x] 002 | supabase/migrations/20261031001800_stock_functions.sql | reserve_stock, release_stock, convert_stock (server-only)
- [x] 003 | supabase/migrations/20261031001900_quote_cart.sql | quote_cart: prices, coupon, shipping, COD, tax, stock issues
- [x] 004 | supabase/tests/manual/part_a_smoke_check.sql | one-off check you run in SQL Editor; rolls itself back
