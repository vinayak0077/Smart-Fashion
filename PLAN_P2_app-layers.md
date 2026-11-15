# PLAN P2: application layers and shared components (Phase 2)

Scope: PART 4 Phase 2 DO items 1-6 (repositories + Supabase adapters, storage/payments adapters, auth adapter with remember-me, services + bootstrap + event wiring, shared components, contract tests with an in-memory adapter).
NOT in scope: real pages (Phase 3+), admin services (Phase 7-8), SEO, new migrations.
Marker for finished files: "// END OF FILE" (JS), "/* END OF FILE */" (CSS), "<!-- END OF FILE -->" (HTML). `.md` notes files have no marker.
Honest limit: no browser, database or Supabase in my workspace. I can write these files; I can NOT run them. They count as "written", not "passed", until you run `npm test` and the checks I give you.
Before Batch 1 you run once: `npm install @supabase/supabase-js marked` (both allowed by D02).
Batches 2-3 read database column names. Migrations received and read (session 2).

## Batch 1 (contracts and the pieces that need no table names)
- [x] 001 | src/repositories/types.js | JSDoc typedefs of every data shape and repository method list (CONTRACTS section 2 and 5)
- [x] 002 | src/repositories/registry.js | holds the active repositories; services call getRepos(); setRepos() lets tests plug in the in-memory adapter
- [x] 003 | src/adapters/backend/supabase/client.js | THE ONLY createClient; custom auth storage for "remember me" (local vs session)
- [x] 004 | src/adapters/backend/supabase/errors.js | translate Supabase / Postgres / Edge Function errors to AppError
- [x] 005 | src/adapters/backend/supabase/functions.js | helper that calls an Edge Function and unwraps the standard error format
- [x] 006 | src/adapters/backend/supabase/auth.js | AuthRepository (sign up/in, Google, reset, session, MFA factors)
- [x] 007 | src/adapters/backend/supabase/pricing.js | PricingRepository (rpc quote_cart)
- [x] 008 | src/adapters/storage/supabase.js | FileStorageRepository (upload, public URL, signed URL, remove)
- [x] 009 | src/adapters/payments/razorpay.js | PaymentGateway (loads hosted checkout script, opens it, calls start-payment / verify-payment). Updated in session 2: createPayment + guest access token (P2-14)

## Batch 2 (data adapters; need the migrations for column names)
- [x] 010 | src/adapters/backend/supabase/catalog.js | CatalogRepository
- [x] 011 | src/adapters/backend/supabase/content.js | ContentRepository
- [x] 012 | src/adapters/backend/supabase/profile.js | ProfileRepository
- [x] 013 | src/adapters/backend/supabase/cart.js | CartRepository
- [x] 014 | src/adapters/backend/supabase/wishlist.js | WishlistRepository
- [x] 015 | src/adapters/backend/supabase/addresses.js | AddressRepository
- [x] 016 | src/adapters/backend/supabase/orders.js | OrderRepository (create-order, start-payment, verify-payment, lookups, reads)
- [x] 017 | src/adapters/backend/supabase/returns-reviews-support.js | ReturnRepository, ReviewRepository, SupportRepository
- [x] 018 | src/adapters/backend/supabase/index.js | builds all Supabase repositories and calls setRepos (the one wiring point)

## Batch 3 (services and bootstrap)
- [x] 019 | src/services/auth-service.js | authService
- [x] 020 | src/services/profile-service.js | profileService
- [x] 021 | src/services/product-service.js | productService
- [x] 022 | src/services/category-service.js | categoryService
- [x] 023 | src/services/content-service.js | contentService
- [x] 024 | src/services/cart-service.js | cartService (guest local cart, account cart, merge, quote)
- [x] 025 | src/services/wishlist-service.js | wishlistService
- [x] 026 | src/services/address-service.js | addressService
- [x] 027 | src/services/coupon-service.js | couponService
- [x] 028 | src/services/checkout-service.js | checkoutService
- [x] 029 | src/services/order-service.js | orderService
- [x] 030 | src/services/return-service.js | returnService
- [x] 031 | src/services/review-service.js | reviewService
- [x] 032 | src/services/support-service.js | supportService
- [x] 033 | src/core/status-labels.js | customer-facing status label mapping (PART 3.3)
- [x] 034 | src/core/bootstrap.js | initPage({ protect, permission })

## Batch 4 (in-memory adapter and contract tests)
- [x] 035 | src/adapters/memory/index.js | in-memory repositories (same interfaces). Written session 4; smoke-run in Node (see P2-19)
- [x] 036 | tests/contract/catalog.contract.test.js | contract suite run against the in-memory adapter (and Supabase when configured)
- [x] 037 | tests/contract/cart-wishlist.contract.test.js | cart and wishlist contracts
- [x] 038 | tests/unit/cart-service.test.js | guest merge, caps, duplicates
- [x] 039 | tests/unit/status-labels.test.js | label mapping

## Batch 5 (shared components and test page)
- [x] 040 | src/components/navbar.js + src/styles/components/navbar.css | all variants
- [x] 041 | src/components/footer.js + css | data-driven footer
- [x] 042 | src/components/drawer.js + css | menu drawer, focus trap
- [x] 043 | src/components/modal.js + css | modal with focus trap
- [x] 044 | src/components/toast.js + css | toast
- [x] 045 | src/components/breadcrumbs.js | breadcrumbs
- [x] 046 | src/components/price.js | price display (uses money.js)
- [x] 047 | src/components/product-card.js + css | baseline product card
- [x] 048 | src/components/gallery.js | gallery base
- [x] 049 | src/components/size-selector.js, color-selector.js | selectors
- [x] 050 | src/components/quantity-stepper.js | stepper
- [x] 051 | src/components/pagination.js | load-more pagination
- [x] 052 | src/components/states.js | empty, error, skeleton
- [x] 053 | src/components/form-field.js + css | labelled fields with validation messages. Verified: styles (.c-field) live in basics.css, so no separate form-field.css; all classes match; all tokens exist
- [x] 054 | components-test.html + src/pages/components-test.js + src/styles/pages/components-test.css | page rendering every component in every state. Rewritten in session 8 (the earlier copy never reached the project). Also updated main.css (imports the page CSS in the pages layer). Written, NOT run in a browser
- [x] 055 | routes.config.js entry note | decided: NO route entry. The test page is a developer file served directly like /admin pages (DECISIONS_LOG P2-23)

## Added during the build
- [x] 056 | supabase/migrations/20261031003100_storefront_availability.sql | (added) storefront_pricing, storefront_variant_prices, get_availability: visitors cannot read inventory, and the effective price must come from SQL. RUN THIS MIGRATION before testing the catalog.
- [x] 057 | src/adapters/backend/supabase/query.js | (added) shared helpers for files 011 onward (run, runWithCount, chunk, publicUrl, currentUserId)
- [x] 058 | src/components/icons.js | (added) icon(name) helper used by drawer, modal, toast. Verified in session 7: uploaded and read; names and tokens OK
- [x] 059 | src/styles/components/basics.css | (added) .c-button styles used by modal.js. Verified in session 7: uploaded and read; names and tokens OK
