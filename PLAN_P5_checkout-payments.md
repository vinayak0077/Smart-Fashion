# PLAN P5: checkout, payments and order confirmation (Phase 5)

Scope: PART 4 Phase 5 DO list: Checkout page (guest and signed-in, saved addresses, PIN check, shipping options from real rules, coupon, Pay online or COD, terms checkbox, reservation countdown), Buy Now session, Razorpay hosted checkout, verify-payment and webhook flows (server side already written in Phase 1), COD flow, order confirmation page (guest access token), guest order lookup page, order emails through the outbox, printable invoice.
NOT in scope: account pages and order detail inside /account (Phase 6), admin (Phase 7-8), SEO (Phase 9).
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), "<!-- END OF FILE -->" (HTML). `.md` notes files have no marker.
Honest limit: no browser, database, Supabase or Razorpay in my workspace. Files count as "written", not "passed", until you run `npm test`, `npm run lint` and the page checks I give you. Payment, webhook and email can only be proven on your Supabase project with Razorpay TEST keys.
Phase 4 status (6 Nov 2026, owner-reported): pages checked in the browser; Google sign-in left for later (provider not enabled yet, "unverified pending credentials"). Supabase's default email sender is rate limited (a few emails per hour); use your own SMTP for heavy testing.

Needs from you:
1. Razorpay TEST keys: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET as Supabase secrets (`supabase secrets set NAME=value`; never paste them into a chat), and the webhook URL in the Razorpay dashboard (supabase/functions/DEPLOY.md section 5). The public key id is returned by `start-payment`, so no VITE_ variable is needed.
2. Email: EMAIL_API_KEY and EMAIL_FROM secrets (Resend) so order emails really send. Until then emails stay queued.
3. UPLOAD before the files that need them (please send in your next message): src/services/checkout-service.js, order-service.js, address-service.js, cart-service.js (only if changed), src/adapters/backend/supabase/orders.js, addresses.js, pricing.js, src/adapters/payments/razorpay.js, src/pages/cart.js, cart.html, src/components/form-field.js, captcha.js, auth-forms.js (CAPTCHA use), src/core/dom.js, src/components/toast.js, modal.js, price.js, icons.js, src/styles/layout.css, scripts/hosting.mjs, supabase/functions/create-order/index.ts, start-payment/index.ts, verify-payment/index.ts, lookup-guest-order/index.ts, supabase/functions/_shared/after-paid.ts, the migration that creates email_outbox, and the placeholder checkout / order-confirmation / track-order pages if they exist.
Open questions I will decide and log (DECISIONS_LOG): (a) how Buy Now sends its single line to quote and create-order (check create-order header for an `items` input); (b) invoice number exists only after shipping, so before that the printable page is titled "Order summary".

## Batch 1 (pure helpers and tests)
- [x] 001 | src/pages/lib/checkout-state.js | pure: form validation (email, phone, address, PIN), Buy Now parameter parsing, payment-method availability, "Place order" blockers
- [x] 002 | tests/unit/checkout-state.test.js | tests for 001
- [x] 003 | src/pages/lib/guest-order-access.js | keep the guest access token per order number (sessionStorage), build the confirmation URL
- [x] 004 | tests/unit/guest-order-access.test.js | tests for 003
- [x] 005 | src/pages/lib/payment-flow.js | the online-payment sequence as one guarded function: create order (idempotency key) -> start payment -> open Razorpay -> verify -> paid / pending / failed; one order on double click; retry on the same order
- [x] 006 | tests/unit/payment-flow.test.js | tests for 005 (double click, failure then retry, pending, payment_error)
- [x] 007 | src/pages/lib/reservation-timer.js | countdown from the reservation end time, expiry callback
- [x] 008 | tests/unit/reservation-timer.test.js | tests for 007

## Batch 2 (checkout page)
- [x] 009 | src/components/address-form.js + src/styles/components/address-form.css | saved-address chooser, new address fields, PIN serviceability check
- [x] 010 | src/components/shipping-options.js + css | options and delivery estimates from the quote
- [x] 011 | src/components/payment-methods.js + css | Pay online / Cash on Delivery (COD charge shown, explicit COD confirm step)
- [x] 012 | src/components/checkout-summary.js + css | lines, coupon, totals from quote_cart, mobile collapsible summary that always shows the total, countdown
- [x] 013 | src/styles/pages/checkout.css | checkout layout
- [x] 014 | checkout.html + src/pages/checkout.js | guest and signed-in, Buy Now, terms checkbox, Place order, failure and stock-conflict messages, form data kept
- [x] 015 | scripts/hosting.mjs (edit) | Razorpay origins in the CSP (P0-15 says unverified)

## Batch 3 (confirmation, tracking, emails)
- [x] 016 | src/pages/lib/order-view.js | pure: status labels, delivery range, polling schedule for pending payment
- [x] 017 | tests/unit/order-view.test.js | tests for 016
- [x] 018 | src/components/order-details.js + css | items, totals, address, status, print layout (shared with Phase 6)
- [x] 019 | order-confirmation.html + src/pages/order-confirmation.js | owner or guest token, pending state that polls, links
- [x] 020 | src/styles/pages/order-confirmation.css | layout
- [x] 021 | track-order.html + src/pages/track-order.js + src/styles/pages/track-order.css | order number + email + CAPTCHA, read-only view
- [x] 022 | supabase/functions/_shared/after-paid.ts (edit) | queue the order confirmation email, clear the cart only after payment is confirmed (needs your OK, P1-53)

## Final
- [x] 023 | ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md, PROGRESS.md | update for all Phase 5 files

## Added (found while reading your uploads, 6 Nov 2026)
- [x] 024 | (added) src/services/buy-now-service.js | quote and create an order from ONE explicit line (Buy Now); checkoutService and cartService only work from the cart. Same checks as checkoutService, cart is never touched
- [x] 025 | (added) src/pages/lib/checkout-source.js | one interface for the page: source = cart or Buy Now (quote, createOrder, finish)
- [x] 026 | (added) supabase/functions/get-order-by-token/index.ts | guest opens THEIR order with order number + access token (DECISIONS_LOG P2-11). Needs your upload of _shared/order-access.ts
- [x] 027 | (added) src/adapters/backend/supabase/orders.js (edit) | getForConfirmation uses get-order-by-token when a guest token is given (replaces the "not available yet" error)
Still to upload for the later files: supabase/functions/_shared/order-access.ts (026 and 016), the migration that creates email_outbox (000900) and the cart tables (022), src/styles/components/basics.css and product-card.css (class names for 009 to 012, 018).
- [x] 028 | (added) src/adapters/payments/razorpay.js (edit) | verifyPayment now sends the guest access token to verify-payment (guests could not be verified without it)

## Added after your browser checks (6 Nov 2026, 16:15)
- [x] 029 | (added) src/components/address-form.js + src/styles/components/address-form.css (edit) | phone box lines up with Full name; the "10 digits" hint is one line under the row
- [x] 030 | (added) src/adapters/backend/supabase/orders.js (edit again) | server orders (raw columns) are converted to the app's order shape for BOTH get-order-by-token and lookupGuest/track (fixes an empty details box)
- [x] 031 | (added) src/components/order-details.js (edit) | empty blocks no longer print the text "null"
- [x] 032 | (added) supabase/functions/create-order/index.ts (edit) | queue the order_placed email for COD orders (written, not run)
- [x] 033 | (added) src/components/checkout-summary.js (edit) | failed picture shows the empty placeholder. FALLBACK ONLY: root cause still open, needs the image address (right-click the picture, Open image in new tab)

