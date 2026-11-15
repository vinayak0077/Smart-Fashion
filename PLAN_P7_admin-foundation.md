<!-- @path: PLAN_P7_admin-foundation.md -->
# PLAN P7: admin foundation (Phase 7)

Scope: PART 4 Phase 7 DO list: admin login with MFA enrolment and enforcement, route/permission guard, shared admin layout (collapsible sidebar, top bar, breadcrumbs, drawers, confirm dialogs), data table component (server-side pagination, sort, filter, bulk selection), access-denied page, dashboard overview from real aggregate RPCs, notifications bell, audit log viewer, staff management (Owner only).
NOT in scope: admin modules (Phase 8: products, orders, returns, customers, support, coupons, reviews, content, shipping, payments, reports, settings), SEO (Phase 9).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), "<!-- END OF FILE -->" (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint` and the checks I give you.
Already on the server (Phase 1, do not rebuild): has_permission(), is_staff(), roles/permissions/staff_members tables, audit_log + triggers, Edge Function admin-staff-actions, Owner script.

## Blockers to know about (owner side)
- Admin sign-in needs a real account plus MFA. Email verification is not working yet, so you cannot create the first account or run the Owner script. Fix this before the Phase 7 browser checks.
- Phase 6 account pages were NOT checked while logged in (skipped by owner, 10 Nov).

Needs from you (only when I reach the batch that needs them):
1. Before Batch 2: supabase/migrations/20261031000200_platform.sql (permission keys), 20261031001100_rls_helpers.sql, the Owner script, src/core/router.js, src/core/routes.config.js, src/services/auth-service.js, src/adapters/backend/supabase/auth.js, the placeholder admin/*.html files (or tell me they do not exist), src/core/bootstrap.js.
2. Before Batch 3: src/components/modal.js, toast.js, form-field.js, button-related css (basics.css), src/core/dom.js, src/core/a11y.js, src/styles/tokens.css.
3. Before Batch 5: the orders, customers, inventory, returns, support migrations (names only first; I will say which to upload).
Open questions I will decide and log (DECISIONS_LOG): (a) admin pages are separate html files under /admin (PART 7 section 18), (b) Chart.js loaded as a package, not a CDN (D32), (c) how a staff user without MFA is sent to /admin/security.html.

## Batch 1 (pure helpers and tests, no uploads needed)
- [x] 001 | src/admin/lib/table-state.js | data-table state: page (default 25, max 100), sort, search, filters, selection, URL params
- [x] 002 | tests/unit/table-state.test.js | tests for 001
- [x] 003 | src/admin/lib/date-range.js | presets and custom range in Asia/Kolkata, previous period
- [x] 004 | tests/unit/date-range.test.js | tests for 003
- [x] 005 | src/admin/lib/breadcrumbs.js | breadcrumb trail for all admin pages
- [x] 006 | tests/unit/breadcrumbs.test.js | tests for 005
- [x] 007 | src/admin/lib/edit-conflict.js | optimistic locking (D35): send loaded version, CONFLICT_VERSION prompt state
- [x] 008 | tests/unit/edit-conflict.test.js | tests for 007

## Batch 2 (access: permissions, guard, login, MFA) - needs upload list 1
- [x] 009 | src/admin/lib/nav-config.js | sidebar groups and which permission shows each link (display only, server decides)
- [x] 010 | tests/unit/nav-config.test.js | tests for 009
- [x] 011 | src/admin/lib/guard-state.js | decide: sign in / enrol MFA / verify MFA / denied / allowed
- [x] 012 | tests/unit/guard-state.test.js | tests for 011
- [x] 013 | src/adapters/backend/supabase/auth.js (edit, instead of a new admin-access.js) | whoAmI, listAllMfaFactors, enrollTotp, verifyMfa, removeMfaFactor
- [x] 014 | src/services/admin-access-service.js | service over 013
- [x] 015 | src/admin/guard.js | runs on every admin page before anything renders
- [x] 016 | admin/login.html + src/admin/pages/login.js | staff sign-in, CAPTCHA, MFA code step
- [x] 017 | admin/security.html + src/admin/pages/security.js | MFA enrolment (QR, code) and removal rules
- [x] 018 | admin/access-denied.html + src/admin/pages/access-denied.js | access-denied page

- [x] 033 | (added) supabase/migrations/20261110000100_admin_whoami.sql | admin_whoami(): staff, role, permissions in one call; aal2 only. RUN by owner
- [x] 034 | (added) tests/unit/ for 009 and 011 are 010 and 012 (above)

009-018 and 033 written 10 Nov 2026 (NOT run in a browser). Batch 2 complete. Pages have no CSS yet (Batch 3 adds admin layout.css after tokens.css is uploaded). CAPTCHA not on admin login (P7-02).

## Batch 3 (layout and components) - needs upload list 2
- [x] 019 | src/admin/layout.js + src/styles/admin/layout.css | sidebar (collapsible), top bar, breadcrumbs, main area
- [x] 020 | src/admin/components/data-table.js + css | server-side table over 001
- [x] 021 | src/admin/components/drawer.js + css | side drawer
- [x] 022 | src/admin/components/confirm-dialog.js + css | confirm with optional required reason
- [x] 023 | src/admin/components/date-range-picker.js + css | over 003
- [x] 024 | src/admin/components/empty-state.js, stat-card.js + css | empty states and clickable stat cards

021, 022, 024 written 10 Nov 2026 (NOT run in a browser; css files: src/styles/admin/drawer.css, confirm-dialog.css, cards.css). 019, 020, 023 written 10 Nov 2026 (NOT run in a browser): src/admin/layout.js, src/styles/admin/layout.css, src/admin/components/data-table.js + src/styles/admin/data-table.css, src/admin/components/date-range-picker.js + src/styles/admin/date-range-picker.css. Added: 035 src/admin/lib/layout-state.js, 036 tests/unit/layout-state.test.js (6 checks passed in my stand-in runner, NOT real `npm test`). src/styles/admin/drawer.css was corrected (replace the earlier copy). Batch 3 complete.

## Batch 4 (dashboard) - needs upload list 3
- [x] 025 | supabase/migrations/20261110000200_admin_dashboard_rpcs.sql | aggregate functions, permission-checked, exclude is_demo by default
- [x] 026 | src/adapters/backend/supabase/admin-analytics.js + src/services/admin-analytics-service.js | dashboard data
- [x] 027 | admin/index.html + src/admin/pages/dashboard.js | real numbers, Chart.js (D32), empty states, clickable cards
- [x] 028 | supabase/tests/db/t06_admin_access.sql | user without staff rows reads nothing; each role sees only its modules

025 and 028 written 10 Nov 2026, NOT run (no database in my workspace): you must RUN 20261110000200_admin_dashboard_rpcs.sql, then t06_admin_access.sql (expect "ALL 33 CHECKS PASSED"). 026 and 027 are waiting for uploads (adapter pattern, registry, admin/index.html, package.json for Chart.js).

026 and 027 written 10 Nov 2026, NOT run in a browser: src/adapters/backend/supabase/admin-analytics.js, src/services/admin-analytics-service.js, src/adapters/backend/supabase/index.js (edited: merges the analytics methods into `auth`), admin/index.html (replaces the placeholder), src/admin/pages/dashboard.js, src/styles/admin/dashboard.css. Added: 037 src/admin/lib/dashboard-model.js, 038 tests/unit/dashboard-model.test.js (11 checks passed in my stand-in runner, NOT real `npm test`). Owner-reported 10 Nov: migration 20261110000100 and 20261110000200 run, t06 gave "ALL 33 CHECKS PASSED". Chart.js must be installed: `npm install chart.js`. Batch 4 complete.

Owner-reported 10 Nov 2026: `npm install chart.js` done; token check passed (252 files, no raw colours or magic pixel sizes); `npm test` 45 files / 492 tests passed (this includes layout-state and dashboard-model). The ESLint part of `npm run lint` was not reported. Still NOT checked in a browser: Batches 2, 3 and 4 pages (needs a staff account with MFA).

## Batch 5 (notifications, audit log, staff) - needs: migrations 000200, 000900, 001600 (seen 10 Nov), admin-staff-actions/index.ts (seen)
Resume note 10 Nov 2026: 026 and 027 were reported missing from the project once; their files were re-uploaded and found complete (marker present), so they stay ticked.
- [x] 029 | notifications bell (group: 039 to 044 below)
- [x] 030 | admin/activity-log.html + page (audit log viewer, read-only) (group: 045 to 050 below)
- [x] 031 | admin/staff.html + page (Owner only, uses admin-staff-actions) (group: 051 to 057 below)
- [x] 039 | (added) src/admin/lib/notification-model.js | shapes notification rows, links, time text, badge text
- [x] 040 | (added) tests/unit/notification-model.test.js | tests for 039
- [x] 041 | (added) src/adapters/backend/supabase/admin-notifications.js | list, count unread, mark read, dismiss
- [x] 042 | (added) src/services/admin-notification-service.js | adminNotificationService
- [x] 043 | (added) src/admin/components/notifications-bell.js + src/styles/admin/notifications.css | bell, panel, one-minute refresh
- [x] 044 | (added) src/admin/layout.js (edited) | mounts the bell for staff with notifications.view
- [x] 045 | (added) src/admin/lib/audit-model.js | shapes audit rows, safe change summary, India-day date range
- [x] 046 | (added) tests/unit/audit-model.test.js | tests for 045
- [x] 047 | (added) src/adapters/backend/supabase/admin-audit.js | read-only audit_log query
- [x] 048 | (added) src/services/admin-audit-service.js | adminAuditService
- [x] 049 | (added) admin/activity-log.html | page shell
- [x] 050 | (added) src/admin/pages/activity-log.js + src/styles/admin/activity-log.css | audit log table
- [x] 051 | (added) src/admin/lib/staff-model.js | roles, form checks, who-can-act display rules
- [x] 052 | (added) tests/unit/staff-model.test.js | tests for 051
- [x] 053 | (added) src/adapters/backend/supabase/admin-staff.js | list staff, call admin-staff-actions
- [x] 054 | (added) src/services/admin-staff-service.js | adminStaffService
- [x] 055 | (added) admin/staff.html | page shell
- [x] 056 | (added) src/admin/pages/staff.js + src/styles/admin/staff.css | staff table, invite, add, change role, disable
- [x] 057 | (added) src/adapters/backend/supabase/index.js (edited) | merges the three new repositories into `auth`

- [x] 035 | (added) src/admin/lib/layout-state.js | active sidebar link, role label
- [x] 036 | (added) tests/unit/layout-state.test.js | tests for 035

- [x] 037 | (added) src/admin/lib/dashboard-model.js | shapes the dashboard RPC results
- [x] 038 | (added) tests/unit/dashboard-model.test.js | tests for 037

## Browser check and fixes (10 Nov 2026, owner-reported)
Owner signed in with MFA and checked: /admin/staff.html (one row, role Owner), the Notifications bell (opens, shows 1), the dashboard (Needs attention and Sales show), /admin/activity-log.html (loads). Console errors were NOT reported. Two small bugs seen in the screenshots:
- [x] 058 | (added) src/admin/pages/security.js (fix) | the QR code shows as a black square; typing the key works. Rewritten 10 Nov 2026 (paint set as inline style, fixed size); NOT run in a browser
- [x] 059 | (added) src/admin/lib/layout-state.js or the whoAmI result (fix) | top bar shows the role "Staff" for an Owner. layout-state.js roleLabel is correct; the cause is in how layout.js or the whoAmI mapping passes role_key (SQL returns role_key). FIXED 10 Nov 2026 in src/admin/layout.js: it read who.role_key / who.display_name but whoAmI returns roleKey / displayName; NOT run in a browser
Not tested yet: invite with a NEW email, add existing account, change role, disable and enable, bell "Mark as read" and "Dismiss", date and text filters on the activity log.

- [x] 060 | (added) src/styles/admin/cards.css (fix) | dashboard numbers looked like letters (1 as I, 0 as O); lining figures set. NOT checked in a browser

- [x] 061 | (added) src/admin/pages/security.js (fix 2) | QR still black after 058: colours sit in style="fill:..." which the copier dropped; now read. NOT checked in a browser

## Final
- [x] 032 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all Phase 7 files

001-008 written 10 Nov 2026. Ran with a small stand-in test runner in my workspace (24 checks passed), NOT with your real `npm test`.

Batch 5 written 10 Nov 2026 (NOT run in a browser, NOT run with real `npm test`): 039-044 notifications bell (layout.js edited), 045-050 activity log, 051-057 staff page (index.js edited). Stand-in runner: 20 checks passed (notification-model 7, audit-model 8, staff-model 5), NOT real `npm test`. 032 (notes update) done in the same session.
