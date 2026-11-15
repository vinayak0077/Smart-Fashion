<!-- @path: PLAN_P8_reviews.md -->
# PLAN P8-I: Reviews moderation (Phase 8, ninth module only)

Scope: PART 7 section 11 and D16 (list reviews; show product, rating, text, customer reference, date and moderation state; approve, hide, reject or investigate; public ratings come only from approved reviews).
NOT in scope: Content (homepage sections, articles, pages, banners) and every later module; changing how customers write or edit reviews (`submit_review_tx` stays as it is, P6-06); photo reviews (deferred, D16); staff replies to reviews (not in the brief).
Rules kept: the browser never changes `reviews` directly; every moderation needs `reviews.moderate` (checked in the database) and writes an audit entry; edits use the version check (D35); the product rating cache is recalculated by the existing trigger from APPROVED reviews only (never by this page); every number comes from the database.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-H: database confirmed (t14 passed, 42 checks). Its `npm test`, lint, lint:tokens and browser checks are NOT reported (owner: "later"). Phase 8-I is a fresh start (no earlier plan).

## Needs from you (before Batch 2)
The migrations that create `reviews` and the rating trigger: supabase/migrations/20261031000900_support_reviews_messaging.sql and 20261031002300_review_rating.sql; the review submit function 20261106000300_review_submit_fn.sql (so moderation matches its rules); src/adapters/backend/supabase/admin-coupons.js (pattern) and src/adapters/backend/supabase/index.js; supabase/tests/db/t14_admin_coupons.sql is already mine. Batch 3 needs nothing new.
Open questions I will decide and log: (a) the four states are pending / approved / hidden / rejected (D16); (b) "investigate" = a private staff note on the review, with the state left unchanged (the brief names no separate state); (c) hiding or rejecting needs a short reason (5 to 500 characters), saved in the audit entry; (d) a customer is shown by name and order number, never by email in the list; (e) column names in Batch 1 are my assumption and are matched in Batch 2.

## Batch 1 (pure helpers and tests)
- [x] 001 | src/admin/lib/review-model.js | state words, filters, sort fields, allowed moves, reason check, stars and excerpt words, customer reference
- [x] 002 | tests/unit/review-model.test.js | tests for 001
- [x] 003 | src/admin/lib/reviews-csv.js | review export as safe CSV text
- [x] 004 | tests/unit/reviews-csv.test.js | tests for 003

## Batch 2 (data) - COMPLETE (005-009; 005 rule: rejected may go back to approved or pending, matching review-model.js; the page sort "product_name" is sent to the database as "product")
- [x] 005 | supabase/migrations/20261111001000_admin_reviews_rpcs.sql | list with filters and counts, one review in full, moderate (version check, reason, note), private note
- [x] 006 | src/adapters/backend/supabase/admin-reviews.js | repository methods
- [x] 007 | src/services/admin-review-service.js | adminReviewService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t15_admin_reviews.sql | permissions, refused moves, version clash, rating cache follows approved only, audit rows

## Batch 3 (pages) - COMPLETE (010-013; written, node syntax check only, NOT run in a browser)
- [x] 010 | admin/reviews.html | list page shell
- [x] 011 | src/admin/pages/reviews.js | table with search, filters, sort, paging, export CSV, review drawer
- [x] 012 | src/admin/components/review-actions.js | approve, hide, reject, back to pending, private note
- [x] 013 | src/styles/admin/reviews.css | page styles

## Final
- [x] 014 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026)
Batch 1 WRITTEN (001-004). Stand-in runner only (18 tests passed), NOT real `npm test`.
Batch 3 and notes WRITTEN (010-014).
<!-- END OF FILE -->
