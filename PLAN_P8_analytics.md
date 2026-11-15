<!-- @path: PLAN_P8_analytics.md -->
# PLAN P8-M: Analytics / Reports (Phase 8, thirteenth module only)

Scope: PART 7 section 14: reports with date filters and CSV export: revenue over time, orders over time, average order value, best-selling products, best-performing categories, low-stock inventory, customer acquisition, returning customers, coupon usage, cancellations and returns, refund totals, payment failures. Every report shows its plain definition and rules. NOT in scope: Settings (next module), the dashboard (Phase 7, already done), third-party analytics (D24: none).
Rules kept: all numbers come from real saved records read by database functions (permission `analytics.view`, checked in the database); the browser never calculates business numbers (it only formats, groups labels and adds a totals row); demo rows (`is_demo`) are left out unless chosen (D23); dates are India calendar days, both ends included; money is shown in rupees from paise; empty data shows an honest empty message, never fake figures; no card data or secrets.
Rule I chose (logged in DECISIONS_LOG): "counted orders" = not cancelled or expired AND payment paid (online confirmed, or Cash on Delivery collected). The Orders-over-time report counts ALL placed orders so demand stays visible.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run the SQL, `npm test`, `npm run lint` and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-M: ALL ITEMS WRITTEN (001-015) on 11 Nov 2026; step marked DONE-WITH-CAVEATS (nothing run: see Notes). Next module: Settings.
Phase 8-L (Payments) is complete: t18 gave "ALL 31 CHECKS PASSED" (3 refund checks skipped), `npm test` 79 files / 818 tests, `lint:tokens` passed, `npm run lint` errors fixed (owner has not re-run it); browser checks postponed ("later"). Phase 8-M is a fresh start.

## Needs from you (before Batch 2)
supabase/migrations/20261031000300_catalog.sql, 20261031000400_customers.sql, 20261031000500_commerce_config.sql (coupons), 20261031000700_returns_refunds.sql, 20261031000800_inventory.sql, supabase/migrations/20261110000200_admin_dashboard_rpcs.sql (my newest pattern for counted orders and demo), supabase/migrations/20261111001300_admin_payments_rpcs.sql is already seen, src/adapters/backend/supabase/admin-analytics.js, src/services/admin-analytics-service.js, src/adapters/backend/supabase/index.js (seen), supabase/tests/db/t18_admin_payments.sql (seen). Batch 1 needs nothing.
Open questions I will decide and log: (a) one database function `admin_report_get(report, query)` handles all 12 reports (one permission check, one place for the rules); (b) top-20 limit for products and categories; (c) week starts on Monday; (d) column names in Batch 1 are my assumption and are matched in Batch 2.

## Batch 1 (pure helpers and tests) - COMPLETE (001-004; stand-in runner: 25 tests passed, NOT the real `npm test`)
- [x] 001 | src/admin/lib/report-model.js | the 12 reports, plain definitions and rules, columns, day / week / month grouping, number formatting, totals
- [x] 002 | tests/unit/report-model.test.js | tests for 001
- [x] 003 | src/admin/lib/reports-csv.js | CSV of one report with the date range and definition at the top (safe against spreadsheet formulas)
- [x] 004 | tests/unit/reports-csv.test.js | tests for 003

## Batch 2 (data) - COMPLETE (005-009, written; migration, t19 and real `npm test` NOT run)
- [x] 005 | supabase/migrations/20261111001400_admin_reports_rpcs.sql | admin_report_get for all 12 reports (date range, grouping, demo choice)
- [x] 006 | src/adapters/backend/supabase/admin-reports.js | repository method
- [x] 007 | src/services/admin-report-service.js | adminReportService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t19_admin_reports.sql | permissions, bad values refused, counted-order rules, demo left out, each report returns rows
- [x] 015 | src/admin/lib/report-model.js (edit) | wording and labels matched to the database function (added)

## Batch 3 (page) - COMPLETE (010-013, written; node syntax check only, NOT run in a browser)
- [x] 010 | admin/analytics.html | page shell
- [x] 011 | src/admin/pages/analytics.js | date range, grouping, report picker, definition, table with totals, Export CSV
- [x] 012 | src/admin/components/report-table.js | the report table (empty state, totals row)
- [x] 013 | src/styles/admin/analytics.css | page styles

## Final - COMPLETE (014)
- [x] 014 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above
## Notes (11 Nov 2026)
Batch 1 WRITTEN (001-004). Stand-in runner only (17 + 8 = 25 tests passed), NOT real `npm test` (expect 81 files). Column names in report-model.js (period, orders, revenue_minor, refunded_minor, net_minor, online_orders, cod_orders, aov_minor, product_name, category_name, units, variant, sku, available, low_stock_level, new_customers, customers, returning_customers, returning_percent, code, uses, discount_minor, cancelled_orders, return_requests, refund_count, failed_count, failed_minor) are ASSUMED and get matched in Batch 2.
Batch 2 WRITTEN (005-009, plus 015 added). Migration 20261111001400 and t19 NOT run (no database in my workspace; expect "ALL 33 CHECKS PASSED", fewer if a SKIPPED note shows). Stand-in check of the service and model with stub files: 13 checks passed, NOT the real `npm test`. Decisions logged in DECISIONS_LOG at the final item (P8M-1 to P8M-8): counted order = not cancelled/expired and payment_status paid, partially_refunded or refunded; Refunded in the revenue report counts only refunds of counted orders; categories count a product in each of its categories (no totals row); returning = a counted order before the period start (or range start); week = Monday; top 20 products and categories, 100 coupons, 500 low-stock rows; at most 731 days, day grouping at most 366 days.
Batch 3 WRITTEN (010-013): admin/analytics.html, src/admin/pages/analytics.js, src/admin/components/report-table.js (written before the page), src/styles/admin/analytics.css. Syntax check (node --check) only; raw colour/px scan of the CSS found none. Item 014: ARCHITECTURE (Phase 8-M), CONTRACTS (8r) and DECISIONS_LOG (P8M-1 to P8M-12) updated.
<!-- END OF FILE -->
