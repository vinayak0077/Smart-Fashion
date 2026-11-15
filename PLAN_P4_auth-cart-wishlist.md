# PLAN P4: authentication, cart and wishlist (Phase 4)

Scope: PART 4 Phase 4 DO list: Auth page (login, signup, forgot password, Google) -> reset-password page -> auth-callback page -> ?next= handling and already-signed-in handling -> Cart page (quote_cart) -> Wishlist page -> guest-to-account merge and cross-tab sync checks (tests) -> price-change and stock notices.
NOT in scope: checkout and payment pages (Phase 5), account pages (Phase 6), admin MFA screens (Phase 7), SEO (Phase 9).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), "<!-- END OF FILE -->" (HTML). `.md` notes files have no marker.
Honest limit: no browser, database or Supabase in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint` and the page checks I give you. Signup, email confirmation, login, reset and Google can only be proven on your real Supabase project (needs the Google provider and redirect URLs set up, see "Needs from you").
Needs from you: (1) Supabase, Authentication, URL Configuration: add `http://localhost:5173/auth/callback` and `/reset-password` (and your real domain later). (2) Google sign-in: Google OAuth client ID and secret entered in Supabase, Authentication, Providers. Until then the Google button shows a clear error. (3) Optional: Cloudflare Turnstile site key as VITE_TURNSTILE_SITE_KEY; without it no CAPTCHA widget is shown and the server decides.
Resume note (6 Nov 2026, later): the owner uploaded the core, service and adapter files. Findings: router.js already has safeNextPath/buildLoginUrl (001-002 withdrawn); cartService already merges, caps to stock, syncs tabs and reports price_changes; wishlistService.list() returns product cards only (no category, no unavailable ids). 011-012 were adjusted to the service's price_changes shape. 003-009 and 010 done. Still needed before 013-023: src/core/dom.js (checked by contract only), src/components/toast.js, modal.js, icons.js, price.js, src/styles/components/basics.css, product-card.css, src/styles/layout.css, tests/unit/cart-service.test.js and src/adapters/memory/index.js (for 017 and 023).
OLD LIST (mostly received): `routes.config.js`, `vite.config.js`, `src/core/bootstrap.js`, `src/core/router.js`, `src/core/validate.js`, `src/core/storage.js`, `src/services/auth-service.js`, `cart-service.js`, `wishlist-service.js`, `src/components/form-field.js`, `quick-add.js`, `product-card.js`, `states.js`, `src/pages/shop.js` and `shop.html` (page pattern), the current placeholder pages for login/cart/wishlist (if they exist as .html files), `src/adapters/backend/supabase/auth.js`, `cart.js`, `wishlist.js`, `src/styles/main.css`, `scripts/hosting.mjs` (CSP for Turnstile).

## Batch 1 (Auth)
- [x] 001 | (withdrawn) src/pages/lib/auth-redirect.js | NOT NEEDED: router.js already has safeNextPath and buildLoginUrl. Delete this file if you saved it.
- [x] 002 | (withdrawn) tests/unit/auth-redirect.test.js | NOT NEEDED, see 001. Delete this file if you saved it.
- [x] 003 | src/components/password-field.js + src/styles/components/password-field.css | show/hide password, strength meter, never logs the value
- [x] 004 | src/components/captcha.js | Turnstile widget (VITE_CAPTCHA_SITE_KEY); no widget and no fake token when no key
- [x] 005 | src/components/auth-forms.js | login, signup, forgot, new-password forms, check-your-inbox, Google button
- [x] 006 | src/styles/components/auth-forms.css + src/styles/pages/auth.css | form styles and auth layout (both imported by the JS files, no main.css line needed)
- [x] 007 | auth.html + src/pages/auth.js | one template for /login, /signup, /forgot-password; Google button; already-signed-in state; resend confirmation
- [x] 008 | reset-password.html + src/pages/reset-password.js | new-password form, expired-link state, success state, link to login
- [x] 009 | auth-callback.html + src/pages/auth-callback.js | finish Google/email-confirm return, then go to safe next
- [x] 010 | routes.config.js | NO CHANGE NEEDED: login, signup, forgot-password, reset-password, auth-callback, cart and wishlist routes already exist

## Batch 2 (Cart)
- [x] 011 | src/pages/lib/cart-view-state.js | pure: quote line issues -> notices, COUPON_* codes -> friendly text, "checkout blocked" flag
- [x] 012 | tests/unit/cart-view-state.test.js | tests for 011
- [x] 013 | src/components/cart-line.js + src/styles/components/cart-line.css | image, name, colour, size, price, stepper, remove, inline notice
- [x] 014 | src/components/order-summary.js + src/styles/components/order-summary.css | subtotal, discount, coupon box, PIN check, "calculated at checkout", total, checkout button
- [x] 015 | cart.html + src/pages/cart.js | quote on every change, stale requests cancelled, empty state (inline SVG), merge toast, price-change and stock notices
- [x] 016 | src/styles/pages/cart.css | cart layout, two columns on desktop (imported by cart.js)
- [x] 013b | (added) catalog.js + product-service.js (edit) + test | productService.getVariantDisplay(variantIds) -> { [variantId]: { image_url, slug } }; a quote line has neither, so the cart shows no picture or link until this exists. NEEDS your upload of src/adapters/backend/supabase/catalog.js, src/services/product-service.js and the migration that creates variants/products/product images
- [x] 017 | tests/unit/cart-merge.test.js | guest cart + account cart merge, capped at stock, no duplicates (memory adapter)

## Batch 3 (Wishlist and sync)
- [x] 018 | src/pages/lib/wishlist-view.js | pure: sort (recent, price up, price down), filter (category, price, availability)
- [x] 019 | tests/unit/wishlist-view.test.js | tests for 018
- [x] 020 | src/components/wishlist-card.js + css | card, move to cart with shared chooser, "no longer available" card
- [x] 021 | wishlist.html + src/pages/wishlist.js | grid, count, sort, filters, clear all with confirm, empty state
- [x] 022 | src/styles/pages/wishlist.css | wishlist layout
- [x] 023 | tests/unit/wishlist-merge.test.js | guest wishlist merge, no duplicates by (product, variant)
- [x] 024 | (dropped) src/core/cross-tab-sync.js | NOT NEEDED: cartService and wishlistService already listen to the storage event

## Final
- [x] 025 | (dropped) src/styles/main.css edit | NOT NEEDED: every Phase 4 CSS file is imported by its own JS file
- [x] 026 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all Phase 4 files
