<!-- @path: docs/MIGRATION_GUIDE.md -->
# Switching provider: file map and steps

**Honest status:** this is a map, not a tested recipe. No other provider has been tried. A new backend is a real piece of work (days, not hours). Use this guide to see how big the job is before you start.

## The idea
Pages never talk to Supabase or Razorpay. The code is layered:
`pages -> services -> repositories -> adapters -> server`.
Only the **adapters** know a provider. To switch, you write new adapters that follow the same function names, and change one setting. ESLint stops anyone importing the Supabase library outside the adapters, so the map below is complete for the browser side.

## Map: what to replace for each kind of provider
| You switch... | Browser files to replace (new adapter folder) | Server files to replace | Also touch |
|---|---|---|---|
| **Database + rules** | `src/adapters/backend/supabase/*.js` (products, orders, cart, admin-*.js, ...) | `supabase/migrations/*.sql` (the tables, row rules, and the pricing/stock/order SQL functions) | `src/repositories/registry.js` (which backend loads), `src/config/index.js` (`VITE_BACKEND`) |
| **Login (auth)** | `src/adapters/backend/supabase/auth.js` | `has_permission()` and staff functions in migrations; `functions/_shared/auth.ts` | `src/services/auth-service.js` and `admin-access-service.js` only if the session shape changes |
| **Image storage** | `src/adapters/storage/*.js` (product, content, avatar, evidence uploads) | storage bucket policies in migrations | stored picture paths in the database stay the same if you keep path names |
| **Payments (Razorpay)** | `src/adapters/payments/*` | `functions/_shared/razorpay.ts`, `payments.ts`, and functions `start-payment`, `verify-payment`, `razorpay-webhook`, `create-refund` | secrets list in `functions/DEPLOY.md`, CSP in `scripts/hosting.mjs` (allowed payment domains), `VITE_RAZORPAY_KEY_ID` |
| **Email** | none | `functions/_shared/email.ts` (one adapter; Resend first) and `functions/send-email` | secrets `EMAIL_PROVIDER`, `EMAIL_API_KEY`, `EMAIL_FROM` |
| **Captcha** | `src/components/captcha.js` | `functions/_shared/captcha.ts` | `VITE_CAPTCHA_SITE_KEY`, `TURNSTILE_SECRET_KEY`, CSP |
| **Shipping provider** | `src/adapters/shipping/provider-interface.js` is the shape to follow | a function that calls the carrier | admin shipping pages already work from your own zones and rates |
| **Hosting (Netlify)** | none | `netlify.toml`, `netlify/edge-functions/seo-inject.js` and `sitemap.js` (Netlify-specific) | `scripts/hosting.mjs` writes `_redirects` and `_headers` in Netlify format: convert them to your host's format |

## The contract you must keep
- Function names and result shapes: `src/repositories/types.js` and `CONTRACTS.md`. If `initBackend()` reports "The data layer is not complete", a function is missing.
- Money: totals, tax, discounts and shipping come from ONE server function (`quote_cart`). The new backend must do the same; the browser must never add up prices.
- Error codes: `AUTH_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`, `OUT_OF_STOCK`, `PRICE_CHANGED`, `CONFLICT_VERSION`, `COUPON_*`, `RATE_LIMITED`, `CONFIG_MISSING`, `NETWORK`, `PAYMENT_FAILED`, `SERVER_ERROR` (list in `CONTRACTS.md`).
- Tests that prove it: `tests/contract/` (the same tests must pass against the new adapter) and `supabase/tests/db/t00` to `t22` (translate them to your database's language).

## Steps (any provider)
1. Make a branch. Do not edit the Supabase adapters; copy the folder to a new name, for example `src/adapters/backend/<newname>/`.
2. Make `npm test` and the contract tests pass against the new adapter with fake data first.
3. Move the data: export from the old database (see `docs/BACKUP_RESTORE.md`), import into the new one, keep ids and picture paths identical.
4. Move the files (pictures) with the same paths.
5. Re-create secrets, webhooks (Razorpay must be given the new webhook address) and email.
6. Set `VITE_BACKEND=<newname>` on a test site, run `npm run test:e2e` and the a11y test, then the launch checklist again.
7. Switch the live site only after a full restore drill into the new system.

## Things that will surprise you
- Row-level security rules in the migrations ARE the security of the shop. A new database needs equivalent rules, or the same checks in your own server code.
- Order history cannot be deleted by design; keep that rule.
- Staff second-factor login (MFA) and the audit log must be rebuilt, not skipped.

<!-- END OF FILE -->
