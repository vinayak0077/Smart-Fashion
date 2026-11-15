# PLAN P1-C: Edge Functions (Phase 1, step 4)

Scope: PART 4 Phase 1 DO item 4: create-order, verify-payment, razorpay-webhook, create-refund, validate-coupon,
lookup-guest-order, generate-order-token, send-email, admin-staff-actions, csv-import-validate (+ the shared code they need).
NOT in scope: demo seed (step 5), full database tests (step 6), browser code (Phase 2).
Marker for finished files: "-- END OF FILE" (SQL), "// END OF FILE" (TypeScript/JS), "<!-- END OF FILE -->" (docs are .md: no marker).
Parts A and B of step 3: smoke checks PASSED on Supabase (owner-reported: "ALL 29 CHECKS PASSED" / "ALL 64 CHECKS PASSED").

## Batch 1 (database helpers + shared basics)
- [x] 001 | supabase/migrations/20261031002700_edge_rate_limit.sql | edge_rate_limit(): counts hits per bucket and time window (server only)
- [x] 002 | supabase/migrations/20261031002800_admin_staff_functions.sql | transactional staff functions: add, set role, disable/enable (last-owner guard, audit row)
- [x] 003 | supabase/functions/_shared/deps.ts | the ONE place that imports the Supabase library (pinned version)
- [x] 004 | supabase/functions/_shared/errors.ts | AppError, error codes, HTTP statuses, database-error translation
- [x] 005 | supabase/functions/_shared/crypto.ts | SHA-256, HMAC, constant-time compare, random access tokens
- [x] 006 | supabase/functions/_shared/validate.ts | input checks (ids, email, phone, PIN, cart lines, address)
- [x] 007 | supabase/functions/_shared/http.ts | request wrapper: CORS, JSON body limit, standard error format
- [x] 008 | supabase/functions/_shared/env.ts | reads secrets; missing ones become CONFIG_MISSING

## Batch 2 (shared: security and payments)
- [x] 009 | supabase/functions/_shared/clients.ts | service-role client and per-request user client
- [x] 010 | supabase/functions/_shared/auth.ts | who is calling; has_permission check
- [x] 011 | supabase/functions/_shared/rate-limit.ts | caller IP + rate-limit helper
- [x] 012 | supabase/functions/_shared/captcha.ts | Cloudflare Turnstile check (skipped only when not configured)
- [x] 013 | supabase/functions/_shared/razorpay.ts | Razorpay REST calls and signature checks
- [x] 014 | supabase/functions/_shared/order-access.ts | guest access tokens, ownership check, customer-safe order JSON
- [x] 015 | supabase/functions/_shared/payments.ts | Razorpay order + payment row, verified capture, failed payment
- [x] 016 | supabase/functions/_shared/after-paid.ts | hook run once when an order becomes paid (email/notification/cart parts WAITING)

## Batch 3 (the functions)
- [x] 017 | supabase/functions/validate-coupon/index.ts | rate-limited coupon preview through quote_cart
- [x] 018 | supabase/functions/create-order/index.ts | checks, lazy release, create_order_tx, Razorpay order
- [x] 019 | supabase/functions/start-payment/index.ts | (added) retry payment on the same pending order
- [x] 020 | supabase/functions/verify-payment/index.ts | checks the checkout signature, asks Razorpay, confirms order
- [x] 021 | supabase/functions/razorpay-webhook/index.ts | verified, replay-safe webhook inbox
- [x] 022 | supabase/functions/lookup-guest-order/index.ts | order number + email lookup (CAPTCHA, rate-limited)
- [x] 023 | supabase/functions/generate-order-token/index.ts | new guest access token (guest proof or staff)
- [x] 024 | supabase/functions/admin-staff-actions/index.ts | invite / add / set role / disable / enable staff

## Batch 4 (import check, deploy notes, tests)
- [x] 025 | supabase/functions/_shared/csv.ts | CSV reader + product import row checks (pure code)
- [x] 026 | supabase/functions/csv-import-validate/index.ts | validate a product CSV, write nothing
- [x] 027 | supabase/functions/DEPLOY.md | exact secrets and deploy commands
- [x] 028 | tests/unit/edge-shared.test.js | unit tests for crypto, validation, signatures, CSV, errors

## Batch 5 (the three files that were WAITING; migrations 004, 006, 007, 009 were attached)
- [x] 029 | supabase/functions/create-refund/index.ts | Razorpay refund from an Edge Function (needs refunds.manage)
- [x] 030 | supabase/functions/send-email/index.ts | outbox worker (secret header, not for browsers)
- [x] 031 | supabase/functions/_shared/email.ts | provider-agnostic email adapter and 7 templates

## Added during this step
- [x] 032 | supabase/migrations/20261031002900_refund_functions.sql | (added) refund_prepare / refund_finish: refund limit, order payment status, return link
- [x] 033 | supabase/migrations/20261031003000_email_outbox_functions.sql | (added) email_outbox_claim / email_outbox_complete for the send-email worker
