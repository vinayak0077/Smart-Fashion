# PLAN P1-B: orders, numbers, triggers and expiry
(Phase 1, step 3, PART B only)

Scope: create_order_tx, transition_order, review-eligibility check, rating-cache trigger, audit triggers (append-only),
reservation-expiry job (pg_cron) with the lazy release function, sequence-based order/invoice/ticket numbers, profile-on-signup trigger.
NOT in scope: Edge Functions (step 4), demo seed (step 5), full database tests (step 6).
Item 008 is a one-off manual check you run yourself; it changes nothing permanently.
Marker for finished files: "-- END OF FILE".
Part A (quote_cart + stock functions): smoke check PASSED (owner-reported, 29/29).

## Batch 1
- [x] 001 | supabase/migrations/20261031002000_number_sequences.sql | sequences + functions for order, invoice and ticket numbers
- [x] 002 | supabase/migrations/20261031002100_profile_on_signup.sql | trigger: create a profiles row when someone signs up
- [x] 003 | supabase/migrations/20261031002200_audit_triggers.sql | audit_log writer + triggers on sensitive tables
- [x] 004 | supabase/migrations/20261031002300_review_rating.sql | review-eligibility check + product rating-cache trigger
- [x] 005 | supabase/migrations/20261031002400_transition_order.sql | transition_order (reads order_status_transitions, idempotent)
- [x] 006 | supabase/migrations/20261031002500_create_order_tx.sql | create_order_tx (re-quotes, reserves stock, one order per idempotency key)
- [x] 007 | supabase/migrations/20261031002600_expiry_job.sql | lazy release function + pg_cron expiry job + cleanup of old rate_limits
- [x] 008 | supabase/tests/manual/part_b_smoke_check.sql | one-off check you run in SQL Editor; rolls itself back
