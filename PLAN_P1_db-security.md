# PLAN P1: tables and security rules (Phase 1, steps 1-2 only)

Scope: PART 4 Phase 1 DO items 1 and 2 (migrations for every 3.5 entity; RLS and storage policies).
NOT in scope (later): SQL functions beyond the security helpers, Edge Functions, demo seed, DB tests.
Count is a best estimate. Marker for finished files: "-- END OF FILE" (SQL) or "// END OF FILE" (JS).

## Batch 1 (tables, part 1)
- [x] 001 | supabase/migrations/20261031000100_foundation.sql | helper schema, updated_at/version triggers, append-only guard
- [x] 002 | supabase/migrations/20261031000200_platform.sql | roles, permissions, staff_members, settings, rate_limits, audit_log + reference rows
- [x] 003 | supabase/migrations/20261031000300_catalog.sql | tax classes, size guides, categories, collections, products, colors, images, variants, FAQs
- [x] 004 | supabase/migrations/20261031000400_customers.sql | profiles, addresses, wishlists, carts, deletion requests
- [x] 005 | supabase/migrations/20261031000500_commerce_config.sql | coupons, shipping zones/rates, serviceable PINs
- [x] 006 | supabase/migrations/20261031000600_orders_payments.sql | orders, items, events, transitions table, coupon redemptions, payments, payment events
- [x] 007 | supabase/migrations/20261031000700_returns_refunds.sql | return requests, return items, refunds
- [x] 008 | supabase/migrations/20261031000800_inventory.sql | inventory, movements (append-only), reservations

## Batch 2 (tables part 2, security rules, checker)
- [x] 009 | supabase/migrations/20261031000900_support_reviews_messaging.sql | support, reviews, email outbox, notifications
- [x] 010 | supabase/migrations/20261031001000_content.sql | articles, homepage sections, banners, announcement bars, navigation, content pages
- [x] 011 | supabase/migrations/20261031001100_rls_helpers.sql | has_permission, is_staff, enable RLS on every table
- [x] 012 | supabase/migrations/20261031001200_rls_platform_catalog.sql | policies: platform + catalog
- [x] 013 | supabase/migrations/20261031001300_rls_customers_commerce.sql | policies: customers, commerce, orders, returns, inventory
- [x] 014 | supabase/migrations/20261031001400_rls_support_content.sql | policies: support, reviews, notifications, content
- [x] 015 | supabase/migrations/20261031001500_storage.sql | 5 buckets (type + size limits) and storage policies
- [x] 016 | supabase/migrations/20261031001600_grants.sql | least-privilege grants, column limits, audit_log write lock
- [x] 017 | scripts/check-rls-coverage.mjs | runnable check: every table has RLS enabled
