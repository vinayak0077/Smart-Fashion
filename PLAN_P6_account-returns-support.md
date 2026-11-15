# PLAN P6: account, returns, support, reviews and content pages (Phase 6)

Scope: PART 4 Phase 6 DO list: account dashboard and every section, order detail with tracking and invoice, cancel and return flows (eligibility from settings), returns and support lists, contact form, review submission, account deletion request, content-page template with seeded policy templates, footer links wired to content_pages.
NOT in scope: admin (Phase 7-8), SEO (Phase 9), Razorpay/email setup (owner skipped, see PROGRESS).
Marker for finished files: "// END OF FILE" (JS/TS), "/* END OF FILE */" (CSS), "<!-- END OF FILE -->" (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint` and the checks I give you.
Source of the server work: DECISIONS_LOG P1-39 and P2-10 (cancel-order, submit-return, submit-review, submit-support, reply-support and the return-restock function do not exist yet), P2-12 (customer SELECT on orders must be limited to safe columns).

Needs from you (send in your next message, only when I reach the batch that needs them):
1. Before Batch 2: the migrations for orders, order_items, order_events, return_requests (+items), reviews, support_tickets (+messages), content_pages, profiles (names only if long: tell me the file names and I will say which to upload), supabase/functions/_shared/order-access.ts, validate.ts, errors.ts, supabase/migrations/20261031002400_transition_order.sql.
2. Before Batch 3: the placeholder account pages and html files (account.html, account-*.html), src/adapters/backend/supabase/returns.js, review.js, support.js, profile.js, addresses.js, wishlist.js, src/services/order-service.js, return-service.js, review-service.js, support-service.js, profile-service.js, src/components/modal.js, form-field.js, toast.js, src/core/dom.js.
3. Before Batch 4: src/components/footer.js, src/pages/product.js (review link), src/components/reviews-section.js.
Open questions I will decide and log (DECISIONS_LOG): (a) cancel rules from D17 (instant before packed, request after packed), (b) return reasons list lives in settings, (c) where photo evidence uploads are validated.

## Batch 1 (pure helpers and tests, no uploads needed)
- [x] 001 | src/pages/lib/account-nav.js | sidebar sections, active section from the URL, login redirect URL (?next=)
- [x] 002 | tests/unit/account-nav.test.js | tests for 001
- [x] 003 | src/pages/lib/order-actions.js | which actions an order shows (cancel, request cancellation, request return, review) from status, delivered date, return window; display only, server decides
- [x] 004 | tests/unit/order-actions.test.js | tests for 003
- [x] 005 | src/pages/lib/return-flow-state.js | 4-step return flow: item and quantity choice, reason, photo rules, review step, validation
- [x] 006 | tests/unit/return-flow-state.test.js | tests for 005
- [x] 007 | src/pages/lib/support-form-state.js | contact and ticket form validation (type, order number, message limits, attachment rules)
- [x] 008 | tests/unit/support-form-state.test.js | tests for 007
- [x] 009 | src/pages/lib/review-form-state.js | rating 1-5, title and text limits, verified-purchase rules display
- [x] 010 | tests/unit/review-form-state.test.js | tests for 009
- [x] 011 | src/pages/lib/content-toc.js | table of contents from sanitized markdown headings, last-updated text
- [x] 012 | tests/unit/content-toc.test.js | tests for 011

## Batch 2 (server: migrations and Edge Functions)
- [x] 013 | supabase/migrations/20261106000100_orders_customer_columns.sql | customer SELECT on orders limited to safe columns (P2-12)
- [x] 014 | (dropped) cancel_order_tx | NOT NEEDED: transition_order already lets a customer cancel before packing and records a request when packed (P6-04). cancel-order (017) calls it
- [x] 015 | supabase/migrations/20261106000500_return_request_fn.sql | create_return_tx (eligibility from delivered_at + return window setting) and return_restock (never credits twice)
- [x] 016 | supabase/migrations/20261106000300_review_submit_fn.sql | submit_review_tx ONLY (verified purchase, one per product, edit goes back to pending). Support functions moved to 045 and 046
- [x] 017 | supabase/functions/cancel-order/index.ts | Edge Function over 014
- [x] 018 | supabase/functions/submit-return/index.ts | Edge Function over 015
- [x] 019 | supabase/functions/submit-review/index.ts | Edge Function over 016
- [x] 020 | supabase/functions/submit-support/index.ts | guest or signed-in, CAPTCHA for guests, rate limited, returns reference ID
- [x] 021 | supabase/functions/reply-support/index.ts | customer reply on own ticket only
- [x] 022 | supabase/functions/request-account-deletion/index.ts | records the request (D34); admin processes it later
- [x] 023 | supabase/tests/db/t05_account_access.sql | other customers' rows are never visible; restock twice is refused

## Added in Batch 2
- [x] 044 | (added) supabase/migrations/20261106000200_hide_staff_notes_columns.sql | staff_note / moderation_note not readable by customers or visitors (written; RUN by owner; may break select=* queries)
- [x] 045 | (added) supabase/migrations/20261106000400_support_fns.sql | create_ticket_tx, reply_ticket_tx. NEEDS your upload of 20261031002000_number_sequences.sql (ticket numbers) and 20261031001400_rls_support_content.sql
- [x] 046 | (added) src/pages/lib/support-form-state.js (edit) | support_requests has `category` (general, order, payment, shipping, return, product, account, other) and `subject`, not a type column: map the 9 types to a category (P6-02)
Still needed for 015 (returns): 20261031000500_commerce_config.sql or wherever settings_public is created, 20261031000800_inventory.sql.

020 and 022 written (7 Nov 2026). 023 written (8 Nov 2026), NOT run. Batch 2 complete.

## Batch 3 (account pages)
NOTE (6 Nov 2026, from routes.config.js): ALL account sections use ONE template, account.html; pages 026-034 are section modules (src/pages/account/*.js) loaded by account.js, not separate .html files. Route /account/profile was added to routes.config.js (P6-01).
- [x] 024 | src/components/account-shell.js + src/styles/components/account-shell.css | sidebar (collapsible on mobile), login redirect, loading state
- [x] 025 | account.html + src/pages/account.js | overview: welcome, summary, recent orders, quick links
- [x] 026 | src/pages/account/profile.js (no html; section module, moved per the NOTE) | view and edit profile, avatar through signed URL
- [x] 027 | src/pages/account/orders.js (section module, no html; per the NOTE) | order list with status labels (uploaded 9 Nov, ends with marker, owner file; NOT run logged in)
- [x] 028 | src/pages/account/order.js (section module, no html; per the NOTE) + src/styles/pages/account-order.css | order detail: items, address, payment, timeline, tracking, cancel / request cancellation, return button (opens 029). Written 9 Nov, NOT run
- [x] 029 | src/components/return-flow.js + src/styles/components/return-flow.css | 4-step return request (cancellation stays in order.js). Written 10 Nov, NOT run
- [x] 030 | src/pages/account/addresses.js (section module, no html; per the NOTE) + src/styles/pages/account-addresses.css | add, edit, delete, default. Written 10 Nov, NOT run
- [x] 031 | (dropped) account wishlist | NOT NEEDED: the sidebar links to the existing /wishlist page (P6-01, P6-15)
- [x] 032 | src/pages/account/returns.js (section module, no html; per the NOTE) | own return requests with status. No message history (P6-15). Written 10 Nov, NOT run
- [x] 033 | src/pages/account/support.js (section module, no html; per the NOTE) + src/styles/pages/account-support.css | own support requests, thread (?ticket=<id>) and reply. Written 10 Nov, NOT run
- [x] 034 | src/pages/account/settings.js (section module, no html; per the NOTE) + src/styles/pages/account-settings.css | password (re-sign-in first), marketing preference, deletion request. Written 10 Nov, NOT run
- [x] 035 | src/styles/pages/account.css (+ src/pages/account.js edited: one import line) | shared account classes. Written 10 Nov, NOT run. Batch 3 complete

## Added in Batch 3 (found when reading the uploaded adapters, 9 Nov 2026)
The adapters and services in your project still say "not available yet" for writes, but the server functions now exist. Pages cannot work until these are fixed. Each needs files I have not seen (see "Needs before 025" below).
- [x] 047 | (added) src/adapters/backend/supabase/returns-reviews-support.js (edit) | submit / edit / reply call submit-return, submit-review, submit-support, reply-support instead of throwing
- [x] 048 | (added) src/adapters/backend/supabase/orders.js | NO EDIT NEEDED (9 Nov): cancel already calls cancel-order; listMine/getMine fields are enough for the account pages
- [x] 049 | (added) src/adapters/backend/supabase/profile.js (edit) | requestDeletion calls request-account-deletion (D34) instead of inserting a row
- [x] 050 | (added) src/services/return-service.js, support-service.js (edit) | input shapes must match the functions and return-flow-state.buildSubmission (multi-item); also uploadAvatar limit 2 MB in the service vs 1 MB in the adapter: make both 1 MB
047, 049, 050 written 9 Nov 2026 (NOT run). New service inputs: returnService.submitRequest({ orderId, ...buildSubmission(state), evidencePaths }, uuidKey); supportService.submitRequest(toSupportPayload(clean) + captchaToken/attachmentPaths, uuidKey); reviewService.submit/edit({ productId, rating, title, body }, uuidKey); profileService.requestAccountDeletion(reason) returns { requestId, status, requestedAt, created }. Keys must be crypto.randomUUID().
Still needed before 025: src/pages/lib/account-nav.js (section keys and paths), routes.config.js (account routes), src/core/router.js, src/services/order-service.js.

## Batch 4 (contact, content, reviews, invoice)
- [x] 036 | contact.html + src/pages/contact.js + src/styles/pages/contact.css | contact form, success state with reference ID, store details from settings. Written 10 Nov, NOT run
- [x] 037 | page.html + src/pages/page.js + src/styles/pages/page.css | content page template (/pages/<slug>), table of contents from the drawn headings. Written 10 Nov, NOT run
- [x] 038 | supabase/seed/content_pages_templates.sql (outside seed/demo, is_demo = false) | About, Shipping, Returns, Privacy, Terms marked "TEMPLATE - REVIEW BEFORE LAUNCH". Written 10 Nov, NOT run (RUN by owner)
- [x] 039 | src/components/review-form.js + src/styles/components/review-form.css (+ src/pages/product.js edited: "Write a review" opens the form in a modal) | review submission from the product page. Written 10 Nov, NOT run. Not linked from a delivered order yet (order.js not changed)
- [x] 040 | src/components/invoice-print.js + src/styles/components/invoice-print.css (+ src/pages/account/order.js edited: "View invoice" button) | print-optimized from the order snapshot. Written 10 Nov, NOT run
- [x] 041 | src/components/footer.js (edit) | footer links wired to content_pages. Written 10 Nov, NOT run

## Final
- [x] 042 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all Phase 6 files


025 and 026 written 9 Nov 2026 (NOT run beyond the logged-out redirect, owner-reported OK). `npm test` 38 files / 445 tests passed after 047-050. Section modules export `render({ shell, session, params })` and live in src/pages/account/. Account-section CSS classes (c-account__form, __avatar, __check, __order-list...) are styled in 035.

028 written 9 Nov 2026 (NOT run). 029 must export `createReturnFlow({ order, formatMoney, onDone })` returning `{ el }`; onDone(message) reloads the order page. order-service.js needed no edit (cancelOrder already reaches cancel-order). Return window days defaults to 7 in order.js (setting not read, P6-12). Review links: 039. Invoice: 040.

029 written 10 Nov 2026 (NOT run). createReturnFlow({ order, formatMoney, onDone, reasons?, uploadEvidence? }) -> { el }. It imports returnService itself and sends returnService.submitRequest({ orderId, ...buildSubmission(state), evidencePaths }, uuid). No photo upload exists in the project, so the photos step says so and continues (P6-13). Reasons: built-in list unless `reasons` is passed (P6-13).

030 written 10 Nov 2026 (NOT run). Uses addressService (list, create, update, remove, setDefault) and components/address-form.js (checkout form; its "save to my account" tick is hidden). Max 20 addresses.

031 dropped, 032 written 10 Nov 2026 (NOT run). returns.js has no CSS file: it reuses c-account__order-cards, __order-card, __badge classes (035 must style them; orders.js uses the same).

033 written 10 Nov 2026 (NOT run). The thread opens at /account/support?ticket=<id> (same route). Status words are humanized as stored (no support map in status-labels.js).

034 written 10 Nov 2026 (NOT run). Remaining in Batch 3: 035 (src/styles/pages/account.css: must style c-account__form, __avatar, __avatar--initials, __avatar-row, __avatar-wrap, __file, __check, __actions, __order-list, __order-cards, __order-card, __order-main, __order-link, __order-meta, __order-status, __order-pay, __badge(--neutral/info/success/warning/danger), __pager, __page-link, __page-now, __summary, __empty, __subtitle, __quick) and the main.css import is NOT needed (pages import their own css), but 035 must be imported by account.js (edit) or by a section.

035 written 10 Nov 2026 (NOT run). Batch 3 complete. account.js got one line: import '../styles/pages/account.css'. Page CSS here is unlayered like account-shell.css (basics.css is in @layer components, so these rules win).

036 written 10 Nov 2026 (NOT run). Store details use public settings store_name, support_email, support_phone, business_hours (the last key is my assumption); missing keys are not shown. No attachment field (P6-19).

037 written 10 Nov 2026 (NOT run). Needs for 038: supabase/migrations/20261031001000_content.sql (content_pages columns) and supabase/seed/005_content.sql (style, what already exists).

038 written 10 Nov 2026 (NOT run). Slugs: about-us, shipping-policy, returns-policy, privacy-policy, terms-and-conditions. 041 (footer) must link to these slugs.

041 written 10 Nov 2026 (NOT run). 042 written 10 Nov 2026. Phase 6 plan complete.
