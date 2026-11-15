<!-- @path: PLAN_P8_shipping.md -->
# PLAN P8-K: Shipping (Phase 8, eleventh module only)

Scope: PART 7 section 12: shipping zones, delivery rates (charge, free-delivery level, delivery days), serviceable PIN codes (with Cash on Delivery yes/no), the Cash on Delivery charge. Manual tracking on orders already exists (8-D) and is NOT repeated. NOT in scope: Payments and every later module.
Rules kept: the browser never changes shipping tables directly; every change needs a permission checked in the database and writes an audit entry; edits use the version check (D35); changing a rate never changes orders already placed (orders store their own totals); the real shipping price is still worked out only by `quote_cart` (no price rule in JavaScript); a provider adapter interface is kept for later (manual tracking only, D21).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-J (Content) is written but its checks are NOT reported (migration 20261111001100 + t16, `npm test`, lint, lint:tokens, browser checks). Phase 8-K is a fresh start.

## Needs from you (before Batch 2) - RECEIVED and read
supabase/migrations/20261031000500_commerce_config.sql (real column names of shipping_zones, shipping_rates, serviceable_pincodes), the migration with their security rules and grants (run `ls supabase/migrations` and send the name), supabase/seed/demo/004_commerce.sql, supabase/migrations/20261111000900_admin_coupons_rpcs.sql, src/adapters/backend/supabase/admin-coupons.js, src/services/admin-coupon-service.js, src/adapters/backend/supabase/index.js, supabase/tests/db/t14_admin_coupons.sql (my newest pattern). Batch 1 needs nothing.
Open questions I will decide and log: (a) PIN codes are added by pasting a list (one PIN per line, or "PIN, city, state, yes/no"), not one by one; (b) states must be the exact official name (GST depends on it); (c) a zone or rate in use is switched off, not deleted, if the table has orders pointing at it; (d) the Cash on Delivery charge is the setting `cod_charge_minor`; (e) Batch 1 column names are my assumption and are matched in Batch 2.

## Batch 1 (pure helpers and tests) - COMPLETE (001-004; stand-in runner: 21 tests passed, NOT the real `npm test`)
- [x] 001 | src/admin/lib/shipping-model.js (edited in Batch 2: method is only standard/express; zone form has states and default) | rupees <-> paise, zone and rate form checks, Cash on Delivery charge check, plain-words wording
- [x] 002 | tests/unit/shipping-model.test.js | tests for 001
- [x] 003 | src/admin/lib/pincode-model.js (edited in Batch 2: added parseStateList) | PIN check, official state names, pasted-list reader, summary
- [x] 004 | tests/unit/pincode-model.test.js | tests for 003

## Batch 2 (data) - COMPLETE (005-010), written, NOT run
- [x] 005 | supabase/migrations/20261111001200_admin_shipping_rpcs.sql | list, save, switch on/off, safe delete for zones and rates; add / update / remove PIN codes in bulk; save the Cash on Delivery charge
- [x] 006 | src/adapters/backend/supabase/admin-shipping.js | repository methods
- [x] 007 | src/services/admin-shipping-service.js | adminShippingService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t17_admin_shipping.sql | permissions, version clash, bad values refused, bulk PIN rules, audit rows
- [x] 010 | src/adapters/shipping/provider-interface.js | empty shipping-provider interface for later (manual only now)

## Batch 3 (pages) - COMPLETE (011-016), written, NOT run in a browser
- [x] 011 | admin/shipping.html | page shell
- [x] 012 | src/admin/pages/shipping.js | zones, rates, PIN codes, Cash on Delivery charge
- [x] 013 | src/admin/components/zone-form.js | zone form
- [x] 014 | src/admin/components/rate-form.js | rate form
- [x] 015 | src/admin/components/pincode-panel.js | paste, preview, save PIN codes
- [x] 016 | src/styles/admin/shipping.css | page styles

## Final - COMPLETE (017)
- [x] 017 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026)
Batch 2 WRITTEN (005-010). REAL columns found: shipping_zones has `states text[]`, `is_default`, NO version column (version = updated_at in microseconds); shipping_rates has `name`, `estimated_min_days`, `estimated_max_days`, method only standard/express, unique (zone_id, method); serviceable_pincodes needs zone_id and state (NOT NULL). So the zone form got states and a default switch, the PIN panel needs a zone and an optional default state. Permission is `shipping.manage`. The Cash on Delivery charge is the settings_public row cod_charge_minor (real version column). The audit triggers for zones and rates were re-attached with more fields; PIN code changes are audited with ONE row per bulk change. t17 has 47 checks.
Batch 1 WRITTEN (001-004). Stand-in runner only (12 + 9 = 21 tests passed), NOT real `npm test` (expect 77 files if 8-J is 75).
Batch 3 WRITTEN (011-016, 11 Nov 2026), node syntax check only. Final notes written (017). Assumptions about the shape of overview() and PIN rows are listed in CONTRACTS 8p.
<!-- END OF FILE -->
