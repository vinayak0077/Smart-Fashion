<!-- @path: PLAN_P8_support.md -->
# PLAN P8-G: Support inbox / Requests (Phase 8, seventh module only)

Scope: PART 7 section 7 (inbox list with filters; request details: request ID, customer or guest contact, related order, subject and message, attachments where supported, date, priority, assignee, status, internal notes and reply history; assign, change priority, change status, private internal notes, reply to the customer; honest email status).
NOT in scope: Coupons and every later module; a new customer-facing support form (already built in Phase 6).
Rules kept: internal notes are never shown to customers; a reply is never shown as "sent" unless the email provider accepted it; sensitive actions need `support.manage` and an audit entry; every number comes from the database.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), the END OF FILE HTML comment (HTML), "-- END OF FILE" (SQL), "// END OF FILE" (TS). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint`, the SQL and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-F: database confirmed (t12 passed). Its Edge Function deploy, `npm test`, lint, lint:tokens and browser checks are NOT reported (owner: "later"). Phase 8-G starts at the owner's request ("continue").

## Needs from you (before Batch 2)
`ls supabase/migrations` (names first); the migrations that create the support tables (tickets, messages, attachments) and the support functions (20261106 support_fns); supabase/functions/reply-support/index.ts and the shared email helper it uses (to see how mail is sent and how "not configured" is told); src/adapters/backend/supabase/admin-customers.js and src/services/admin-customer-service.js (as the pattern); src/adapters/backend/supabase/index.js. Batch 3 needs nothing new.
Open questions I will decide and log: (a) status words: the database words versus the six in the brief (new, open, in progress, waiting for customer, resolved, closed); (b) staff replies go through an Edge Function that says plainly when no email provider is set; (c) assignee is any active staff member with `support.view`; (d) attachments are listed by name and size only (bucket is private).

## Batch 1 (pure helpers and tests)
- [x] 001 | src/admin/lib/support-model.js | status words, filters, sort fields, priority words, request types, assign / status / priority / note / reply checks
- [x] 002 | tests/unit/support-model.test.js | tests for 001
- [x] 003 | src/admin/lib/support-csv.js | request export as safe CSV text
- [x] 004 | tests/unit/support-csv.test.js | tests for 003

## Batch 2 (data) - needs upload list above
- [x] 005 | supabase/migrations/20261111000800_admin_support_rpcs.sql | list with filters and counts, one request in full, assign, priority, status, internal note
- [x] 006 | src/adapters/backend/supabase/admin-support.js | repository methods
- [x] 007 | src/services/admin-support-service.js | adminSupportService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t13_admin_support.sql | permissions, refused steps, private notes stay private, audit rows
- [x] 010 | supabase/functions/admin-support-reply/index.ts | staff reply to the customer by email, honest when not sent

## Batch 3 (pages)
- [x] 011 | admin/requests.html | list page shell
- [x] 012 | src/admin/pages/requests.js | table with search, filters, sort, paging, export CSV
- [x] 013 | admin/request-details.html | details page shell
- [x] 014 | src/admin/pages/request-details.js | whole request view and conversation
- [x] 015 | src/admin/components/support-actions.js | assign, priority, status, note and reply forms
- [x] 016 | src/styles/admin/requests.css | page styles

## Final
- [x] 017 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026, Batches 1-2 finished)
Batch 1 WRITTEN (001-004). Stand-in runner: 17 tests passed for the 2 new test files (13 + 4), NOT real `npm test` (expect 68 files if 8-F is 66).
Batch 2 WRITTEN (005-010). NOT run: no database, Supabase or Deno in my workspace (node syntax check only for the JS files). RUN supabase/migrations/20261111000800_admin_support_rpcs.sql in the Supabase SQL Editor and tell me any error; then RUN supabase/tests/db/t13_admin_support.sql (expect a red error starting "ALL 33 CHECKS PASSED"); then deploy: supabase functions deploy admin-support-reply --use-api.
Choices to log: the database status words are kept (open, pending_staff, pending_customer, resolved, closed); "New" and "In progress" from the brief are NOT separate states ("Open" = new or reopened, "Waiting for staff" = the customer replied, "Waiting for customer" = staff replied); staff moves: open or waiting for staff -> waiting for customer, resolved, closed; waiting for customer -> waiting for staff, resolved, closed; resolved -> open, closed; closed -> open; assign, priority, status and notes are database functions (support.manage) with audit rows holding status words only; private notes are support_messages rows with is_internal = true and do not touch last_message_at; a reply goes through the Edge Function admin-support-reply, which queues ONE email_outbox row (template support_reply) only when email is configured, otherwise the reply is saved as "not_sent"; the details page shows the real email state from the outbox (queued, sent, failed, not sent); attachments are listed by file name only; the history is the message thread plus the audit log (no separate events table).
ASSUMED, check if t13 fails: audit_log accepts entity types support_requests and support_notes (and an audit trigger on support_requests may also write rows, so counts can be higher); email_outbox accepts template support_reply; customers cannot read is_internal rows through RLS; staff_members.display_name is set; the Edge Function error body shape (admin-support.js).
Batch 3 WRITTEN (011-016), item 017 (notes) done. NOT run in a browser. Page field names for the details answer are assumed (see DECISIONS_LOG P8G-8).
<!-- END OF FILE -->
