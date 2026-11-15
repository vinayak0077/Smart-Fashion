# PLAN P1-D: demo seed and database tests (Phase 1, steps 5-6)

Scope: PART 4 Phase 1 DO items 5 and 6.
- Item 5: `supabase/seed/demo/` (labeled demo data, every row `is_demo = true`) + the one-time Owner provisioning script (separate file, NOT a seed).
- Item 6: database tests as SQL scripts you run in the Supabase SQL Editor (development project only). Each one rolls itself back, like the Part A / Part B checks.
NOT in scope: browser code (Phase 2+), deploying Edge Functions (see DEPLOY.md, still waiting on you), new migrations (none planned).
Marker for finished files: "-- END OF FILE" (SQL). `.md` notes files have no marker.
Honest limit: there is no database in my workspace, so I can write these files but NOT run them. They count as "written", not "passed", until you run them and report the result.
Result format of every test file: a red error that starts with "ALL <n> CHECKS PASSED" (good) or "FAILED: ..." (copy it to Claude).

## Batch 1 (demo seed and Owner script)
- [x] 001 | supabase/seed/demo/001_catalog.sql | demo tax class, size guide, categories (2 levels), collections
- [x] 002 | supabase/seed/demo/002_products.sql | demo products, colors, images (placeholder paths), variants, category links, related products
- [x] 003 | supabase/seed/demo/003_stock.sql | demo inventory rows + initial stock movements
- [x] 004 | supabase/seed/demo/004_commerce.sql | demo coupons, shipping zone and rates, PIN codes, store settings the checkout needs
- [x] 005 | supabase/seed/demo/005_content.sql | demo articles, navigation, homepage sections, banner, announcement bar, content pages, FAQs
- [x] 006 | supabase/seed/provision-owner.sql | ONE-TIME script: makes one existing signed-up user the Owner (never run by seeds)

## Batch 2 (database tests)
- [x] 007 | supabase/tests/db/t00_seed_check.sql | seed sanity: every demo row flagged, prices and stock valid, a demo cart quotes correctly
- [x] 008 | supabase/tests/db/t01_rls_isolation.sql | a customer cannot read or change another customer's rows; visitors see only published data
- [x] 009 | supabase/tests/db/t02_quote_cart.sql | sale window edges, coupon limits, rounding, stock issues, line totals sum to the order total
- [x] 010 | supabase/tests/db/t03_orders_expiry.sql | idempotent create_order, reservation expiry and release
- [x] 011 | supabase/tests/db/t04_webhook_transitions.sql | duplicate webhook replay (payment_events), illegal order transitions
