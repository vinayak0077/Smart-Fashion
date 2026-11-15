<!-- @path: PLAN_P8_settings.md -->
# PLAN P8-N: Store Settings (Phase 8, fourteenth and last module)

Scope: PART 7 section 16 only: one Settings page where staff with `settings.manage` edit store details, seller and tax-invoice details, social links, Cash on Delivery options, return window, stock hold time, new-arrivals days, shipping/returns text, SEO defaults. Plus an "Integrations" panel (guidance only). NOT in scope: shipping rates (Shipping module), announcement bars (Content module), per-item low-stock levels (Inventory), staff roles (Phase 7).
Rules kept: only keys on a built-in allow-list can be saved (the database refuses all others); every save is checked in the database (permission, value rules, version = no silent overwrite D35) and written to the audit log (private values: key and version only, never the value); secrets (API keys, webhook secrets) are NEVER stored or shown: the Integrations panel only names which secret goes where; money typed in rupees, saved in paise; no setting is added unless some existing code reads it (no fake switches).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), HTML comment (HTML), "-- END OF FILE" (SQL). `.md` notes have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run the SQL, `npm test`, `npm run lint` and the browser checks I give you. The count is a best estimate.

## Resume note
Phase 8-N: ALL ITEMS WRITTEN (001-014) on 11 Nov 2026; step DONE: database and unit checks passed (see Notes); browser checks still open. This was the last Phase 8 module.
Started as a fresh start. Phase 8-M (Analytics) results you reported: t19 "ALL 32 CHECKS PASSED" (1 skipped), `npm test` 81 files / 843 tests, `lint:tokens` passed (424 files); browser checks postponed ("later").

## Needs from you (before Batch 3)
Batch 2 files were received. Batch 3 needs: admin/shipping.html, src/admin/pages/shipping.js, src/styles/admin/shipping.css (my newest page pattern), src/admin/components/zone-form.js (form pattern), src/admin/components/confirm-dialog.js, src/admin/lib/edit-conflict.js.
Open questions I will decide and log: (a) one function pair `admin_settings_list()` / `admin_setting_save(key, value, expected_version)`; (b) allow-list lives in the database function and is mirrored in settings-model.js; (c) tax stays server-side (D07): shown read-only; currency and locale fixed (India-only, D06): shown read-only; order number format is fixed by the database: shown read-only.

## Batch 1 (pure helpers and tests) - COMPLETE (001-004; 001-002 edited: COD charge removed, it stays on the Shipping page; stand-in runner: 21 + 4 = 25 tests passed, NOT the real `npm test`)
- [x] 001 | src/admin/lib/settings-model.js | the editable settings (sections, labels, help text, types, limits), value checks, rupees/paise, change list
- [x] 002 | tests/unit/settings-model.test.js | tests for 001
- [x] 003 | src/admin/lib/integration-guide.js | integrations list (Supabase, Razorpay, email, Turnstile, Google): secret names, where to set them, commands; never values
- [x] 004 | tests/unit/integration-guide.test.js | tests for 003

## Batch 2 (data) - COMPLETE (005-009, written; migration, t20 and real `npm test` NOT run)
- [x] 005 | supabase/migrations/20261111001500_admin_settings_rpcs.sql | admin_settings_list, admin_setting_save (allow-list, checks, version, audit)
- [x] 006 | src/adapters/backend/supabase/admin-settings.js | repository
- [x] 007 | src/services/admin-settings-service.js | adminSettingsService
- [x] 008 | src/adapters/backend/supabase/index.js (edit) | merge the new repository
- [x] 009 | supabase/tests/db/t20_admin_settings.sql | permission, unknown key refused, bad values refused, version conflict, audit row without private value

## Batch 3 (page) - COMPLETE (010-013, written; node syntax check only, NOT run in a browser)
- [x] 010 | admin/settings.html | page shell
- [x] 011 | src/admin/pages/settings.js | sections, save one section at a time, conflict message, read-only facts, integrations panel
- [x] 012 | src/admin/components/settings-form.js | form for one section (fields, errors, Save)
- [x] 013 | src/styles/admin/settings.css | page styles

## Final - COMPLETE (014)
- [x] 014 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all files above

## Notes (11 Nov 2026)
Batch 2 WRITTEN (005-009). Migration 20261111001500 and t20 NOT run (no database in my workspace; expect "ALL 48 CHECKS PASSED", 46 if the 2 audit checks are skipped). The COD charge is NOT in Settings (Shipping page owns it). Allow-list of 22 keys lives in private.admin_setting_rule() and is mirrored in settings-model.js. ASSUMED: audit triggers already cover settings_public / settings_private; version column rises on update; test can delete rows in both tables. Decisions to log at the final item: P8N-1 one function pair; P8N-2 allow-list in the database; P8N-3 empty value removes a setting; P8N-4 COD charge stays on Shipping; P8N-5 integrations are guidance only (browser cannot read Edge Function secrets); P8N-6 tax, currency, order-number format, low-stock levels shown read-only.
Batch 3 WRITTEN (010-013): admin/settings.html, src/admin/pages/settings.js, src/admin/components/settings-form.js, src/styles/admin/settings.css. Syntax check (node --check) only; raw colour/px scan of the CSS found none. Item 014: ARCHITECTURE (Phase 8-N), CONTRACTS (8s) and DECISIONS_LOG (P8N-1 to P8N-10) updated. Stand-in test runs total 25 tests (Batch 1) only: NOT the real `npm test`.
Owner results (11 Nov 2026): migration 20261111001500 ran; t20 "ALL 48 CHECKS PASSED" (no audit checks skipped); `npm test` 83 files / 868 tests passed; `lint:tokens` passed (432 files). `npm run lint` passed clean (eslint + lint:tokens, 432 files). NOT reported: browser checks (postponed, "later").
<!-- END OF FILE -->
