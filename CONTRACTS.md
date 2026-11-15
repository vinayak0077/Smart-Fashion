<!-- @path: CONTRACTS.md -->
# CONTRACTS

The exact shape of every function other code is allowed to depend on. If you change a signature, change it
here in the same commit. Types are written in a TypeScript-like notation for readability; the code itself is
plain JavaScript with JSDoc.

**Status legend:** `IMPLEMENTED` = exists and is tested in Phase 0. `DRAFT` = signature agreed now, built in the
phase named; the data shapes in section 2 are finalized in Phase 1 (when the database schema exists) and
Phase 2 (when services are written). Changing a DRAFT is allowed but must be logged in `DECISIONS_LOG.md`.

---

## 0. Conventions that apply everywhere

1. **Money** is an integer number of **paise** (`129900` = ₹1,299). Never decimals. Suffix every money field `_minor`.
2. **Time** is stored and sent as an ISO 8601 UTC string (`2026-03-12T10:00:00Z`); displayed in `Asia/Kolkata`.
3. **IDs** are strings (UUIDs). Slugs are lowercase-hyphen strings.
4. **Errors:** every service function either returns its result or **throws `AppError`**. Never returns `{error}`, never throws a raw error. Wire format: `{ "error": { "code", "message", "details?" } }`. Codes are in section 3.5.
5. **Async:** every service function that talks to the network is `async` and accepts an optional last argument `{ signal?: AbortSignal }` so stale requests can be cancelled. Cancelled requests throw an `AppError` with `details.aborted === true` (callers normally ignore them).
6. **Idempotency:** `createOrder`, `startPayment`, `submitRequest` (returns/support) and `submit` (reviews) take or generate an `idempotencyKey` (UUID). The same key always returns the same result.
7. **Prices are never sent by the browser.** A cart line is only `{ variant_id, quantity }`.
8. **Layering:** `pages -> services -> repositories -> adapters -> server`. A page may import services and `src/core/*` only.

---

## 1. Environment configuration (`src/config/`), IMPLEMENTED

```ts
// src/config/index.js
type ConfigGroup = 'core' | 'payments' | 'captcha';
type ConfigProblem = { name: string; reason: 'missing'|'placeholder'|'invalid-url'|'unsupported-value'|'secret-exposed-to-browser' };

assertConfig(opts?: { groups?: ConfigGroup[]; env?: Record<string,unknown> }): ConfigProblem[]   // [] means configured. NAMES only, never values.
getConfig(env?): Readonly<{ backend, supabaseUrl, supabaseAnonKey, siteUrl, storagePublicBucket,
                            razorpayKeyId, captchaSiteKey, sentryDsn }>   // '' for unset/placeholder; siteUrl has no trailing '/'
isPlaceholder(value: unknown): boolean
looksLikeServiceRoleKey(value: unknown): boolean

// src/config/features.js
getFeatures(env?): Readonly<{ online: boolean; captcha: boolean; monitoring: boolean }>
```
Groups: `core` = VITE_BACKEND (must be `supabase`), VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_SITE_URL, VITE_STORAGE_PUBLIC_BUCKET. `payments` = VITE_RAZORPAY_KEY_ID. `captcha` = VITE_CAPTCHA_SITE_KEY.

```ts
// src/components/setup-required.js
renderSetupRequired(problems: ConfigProblem[], opts?: { mount?: HTMLElement|null }): HTMLElement
```

---

## 2. Data shapes (DRAFT, finalized in Phase 1/2)

```ts
type Money = number;               // integer paise
type ISODate = string;

type Session = { userId: string; email: string; emailConfirmed: boolean; roles: string[]; aal: 'aal1'|'aal2' };
// A page never sees the raw Supabase session object; authService maps it to this.

type Profile = { id: string; full_name: string; phone: string|null; avatar_url: string|null; marketing_opt_in: boolean };

type ProductSummary = { id: string; slug: string; name: string; image_url: string; price_minor: Money;
                        compare_at_minor: Money|null; in_stock: boolean; badges: string[]; rating_avg: number|null; rating_count: number };
type Variant = { id: string; sku: string; color: string; size: string; price_minor: Money; compare_at_minor: Money|null; image_url: string|null };
type Product = ProductSummary & { description_html: string; variants: Variant[]; images: { url: string; alt: string }[];
                                  category_slugs: string[]; fabric?: string; care?: string };

type Category   = { id: string; slug: string; name: string; parent_id: string|null; image_url: string|null; sort_order: number };
type Collection = { id: string; slug: string; name: string; description: string|null; image_url: string|null };

type CartLine = { variant_id: string; quantity: number };           // the ONLY thing stored locally or in cart_items

type QuoteLine = { variant_id: string; product_name: string; color: string; size: string; unit_price_minor: Money;
                   compare_at_minor: Money|null; quantity: number; line_subtotal_minor: Money; line_discount_minor: Money;
                   tax_minor: Money; issues: Array<'out_of_stock'|'insufficient_stock'|'unavailable'|'price_changed'> };
type Quote = { lines: QuoteLine[];
               coupon: { code: string; valid: boolean; error_code?: string; discount_minor: Money } | null;
               shipping: { method: string; charge_minor: Money; estimated_min_days: number; estimated_max_days: number; serviceable: boolean };
               cod_charge_minor: Money; tax: { total_minor: Money; breakup: unknown[] };
               subtotal_minor: Money; discount_total_minor: Money; total_minor: Money; currency: 'INR' };
// Quote is exactly what the SQL function quote_cart returns (PART 3.4).

type Address = { id: string; full_name: string; phone: string; line1: string; line2: string|null; landmark: string|null;
                 city: string; state: string; pincode: string; is_default: boolean };

type OrderStatus   = 'pending_payment'|'awaiting_confirmation'|'confirmed'|'processing'|'packed'|'shipped'|'delivered'|'cancelled'|'expired';
type PaymentStatus = 'unpaid'|'pending'|'paid'|'failed'|'partially_refunded'|'refunded';
type ReturnStatus  = 'submitted'|'under_review'|'approved'|'rejected'|'item_received'|'refund_processing'|'refunded'|'closed';
// Three SEPARATE state machines (PART 3.3). Never put them in one field.

type Order = { id: string; order_number: string; placed_at: ISODate; order_status: OrderStatus; payment_status: PaymentStatus;
               items: OrderItem[]; totals: Omit<Quote,'lines'|'coupon'>; address: Address; tracking?: { carrier: string; number: string; url: string|null } };
type OrderItem = { id: string; name: string; sku: string; color: string; size: string; image_url: string|null;
                   unit_price_minor: Money; discount_minor: Money; tax_minor: Money; quantity: number };

type ReturnRequest = { id: string; order_item_id: string; type: 'cancellation'|'return'|'refund'; status: ReturnStatus; reason: string; created_at: ISODate };
type Review = { id: string; product_id: string; rating: 1|2|3|4|5; title: string|null; body: string; created_at: ISODate; verified_purchase: boolean };
type SupportThread = { id: string; subject: string; status: string; messages: { id: string; from: 'customer'|'staff'; body: string; created_at: ISODate }[] };
type Article = { id: string; slug: string; title: string; excerpt: string; body_html: string; image_url: string|null; published_at: ISODate };
type PublicSettings = Record<string, string|number|boolean>;   // only keys marked public in the database
```

---

## 3. Core utilities (`src/core/`), IMPLEMENTED

### 3.1 `money.js`
```ts
CURRENCY = 'INR'; LOCALE = 'en-IN'
isMinor(v: unknown): boolean                                   // safe integer?
formatMoney(minor: number, o?: { fractions?: 'auto'|'always'|'never' }): string   // 129900 -> "₹1,299"; 129950 -> "₹1,299.50"; throws TypeError if not an integer
parseMoney(text: string): number | null                       // "₹1,299.50" -> 129950; null if invalid, negative, or >2 decimals
add(a, b), subtract(a, b), sum(values[]), multiply(minor, qty)   // integers only; throw TypeError otherwise
discountPercent(compareAtMinor, priceMinor): number            // display label only; rounded DOWN; 0 if no saving
```

### 3.2 `dom.js`
```ts
h(tag: string, props?: Record<string,unknown>, children?: Child | Child[]): HTMLElement
//   props: class|className (string|array), dataset (object), style (OBJECT only; strings throw), on<Event> (function),
//          true/false boolean attributes, value/checked/selected/disabled/indeterminate set as properties.
//   Text children are ALWAYS text (never parsed). Throws on: script/style/iframe/object/embed tags, innerHTML/outerHTML/srcdoc props.
//   Unsafe URLs in href/src/action/... are dropped with a console warning.
escapeText(value: unknown): string
isSafeUrl(value: unknown): boolean            // http, https, mailto, tel, or relative. False for javascript:, data:, //host
clear(el), replaceContent(el, ...nodes), qs(sel, root?), qsa(sel, root?)
SAFE_HTML_CONFIG                              // the DOMPurify allowlist (admin-authored content)
sanitizeToFragment(html: string, config?): DocumentFragment
setSafeHTML(el: HTMLElement, html: string, config?): HTMLElement
```
Allowed tags in `setSafeHTML`: p br hr strong b em i u s span blockquote code pre h2 h3 h4 ul ol li a img figure figcaption table thead tbody tr th td. Allowed attributes: href title alt src width height loading colspan rowspan target rel. Links opened in a new tab always get `rel="noopener noreferrer"`.

### 3.3 `router.js` (and `/routes.config.js`)
```ts
ROUTES: Route[]; matchRoute(pathname): { route: Route; params: Record<string,string> } | null
buildPath(routeName, params?): string                          // throws if a param is missing
getCurrentRoute(loc?): { route, params } | null
getPathParam(name: string, loc?): string | null
getQuery(loc?): URLSearchParams
setQuery(updates: Record<string, string|number|null|undefined|Array<string|number>>, opts?: { replace?: boolean }): string
//   null/undefined/'' removes a key; arrays become repeated keys (?size=M&size=L); no page reload.
buildUrl(routeName, params?, query?): string                   // buildUrl('product',{slug:'a'},{color:'navy'}) -> "/products/a?color=navy"
safeNextPath(next: unknown, fallback?: string): string         // same-site paths only; refuses login pages (no loops)
buildLoginUrl(loc?): string                                    // "/login?next=%2Fcart"
```
Route names: home, shop, category, collection, new-arrivals, sale, trending, featured, product, search, articles, article, page, contact, login, signup, forgot-password, reset-password, auth-callback, cart, wishlist, checkout, order-confirmation (param `orderNumber`), track-order, account, account-orders, account-order (param `id`), account-addresses, account-settings, account-returns, account-support, not-found.

### 3.4 `events.js`
```ts
EVENTS = { AUTH_CHANGED: 'auth:changed', CART_CHANGED: 'cart:changed', WISHLIST_CHANGED: 'wishlist:changed' }
on(event, handler): () => void        // returns an unsubscribe function
off(event, handler), once(event, handler): () => void, emit(event, payload?)
createEventBus(): { on, off, once, emit }      // independent bus (tests)
```
A listener that throws is logged and skipped; the others still run.

### 3.5 `errors.js`
```ts
class AppError extends Error { code: ErrorCode; details?: unknown; toJSON(): { error: { code, message, details? } } }
new AppError(code, message?, details?)          // unknown code -> SERVER_ERROR; default message = friendly text for the code
ERROR_CODES: AUTH_REQUIRED | FORBIDDEN | NOT_FOUND | VALIDATION_FAILED | OUT_OF_STOCK | PRICE_CHANGED |
             COUPON_INVALID | COUPON_EXPIRED | COUPON_MIN_ORDER | COUPON_NOT_ELIGIBLE | COUPON_LIMIT_REACHED |
             COUPON_ALREADY_USED | COUPON_NOT_STARTED | CONFIG_MISSING | NETWORK | RATE_LIMITED |
             CONFLICT_VERSION | PAYMENT_FAILED | SERVER_ERROR
isKnownCode(code), isAppError(v), isAbortError(v), codeFromHttpStatus(n)
normalizeError(anyThrown): AppError             // wire envelope, HTTP status, network failure, abort -> AppError; everything else -> generic SERVER_ERROR (original text is NEVER copied)
userMessage(anyThrown): string                  // text safe to show a person
```

### 3.6 `validate.js`
```ts
isBlank(v), isEmail(v), isIndianPhone(v), normalizeIndianPhone(v): string|null /* 10 digits */, isPin(v) /* 6 digits, first 1-9 */,
minLength(v,n), maxLength(v,n)
passwordStrength(pw): { ok: boolean; score: 0|1|2|3|4; issues: Array<'too_short'|'too_long'|'needs_letter'|'needs_number'|'too_common'> }
PASSWORD_MIN_LENGTH = 8; PASSWORD_MAX_BYTES = 72
rules.{required,email,phone,pin,minLength,maxLength,password}(...): (value) => string|null
validateFields(schema: Record<string, Rule[]>, values): { valid: boolean; errors: Record<string,string> }   // first failure per field
```
Client-side only. The server validates everything again.

### 3.7 `format.js`
```ts
DISPLAY_TIME_ZONE = 'Asia/Kolkata'
toDate(v): Date | null
formatDate(v, style?: 'date'|'time'|'datetime'): string       // "12 Mar 2026" | "4:30 pm" | "12 Mar 2026, 4:30 pm"; '' if invalid
formatRelative(v, now?: Date): string                          // "just now", "5 minutes ago", "tomorrow"; older than 30 days -> the date
formatOrderNumber(v): string                                    // trim + uppercase; '' if it cannot be an order number (final format set in Phase 1)
```

### 3.8 `storage.js`
```ts
STORAGE_PREFIX = 'sf:'
createStore(opts?: { backend?: Storage; prefix?: string }): { get(key, fallback?), set(key, value): boolean, remove(key), keys(): string[], clear() }
local, session                                                  // ready-made stores (memory fallback if the browser blocks storage)
onStorageChange(cb: ({ key, newValue, oldValue }) => void, opts?): () => void   // other-tab changes to "sf:" keys only
```

### 3.9 `a11y.js`
```ts
getFocusable(container): HTMLElement[]
trapFocus(container): () => void                // call the result to release
rememberFocus(): () => void                      // call the result to return focus to the opener
announce(message: string, opts?: { politeness?: 'polite'|'assertive' }): void   // uses #sf-live-polite / #sf-live-assertive (creates them if missing)
prefersReducedMotion(): boolean
focusMain(): void
```

---

## 4. Services (`src/services/`), DRAFT, built in Phase 2 unless noted

Names are mandatory (PART 3.10). All functions below are `async` unless marked sync and may throw `AppError`.

```ts
authService {
  signUp({ email, password, fullName, captchaToken? }): Promise<{ needsEmailConfirmation: true }>
  signIn({ email, password, remember: boolean, captchaToken? }): Promise<Session>
  signInWithGoogle({ next? }): Promise<void>                    // redirects; returns via /auth/callback
  signOut(): Promise<void>
  restore(): Promise<Session | null>                            // called once per page load
  resetPasswordRequest(email, captchaToken?): Promise<void>     // always succeeds visibly (no account enumeration)
  updatePassword(newPassword): Promise<void>
  getSession(): Session | null                                  // sync, from memory
  hasRole(role: string): boolean                                // sync
  hasPermission(permission: string): Promise<boolean>
  onChange(handler: (session: Session|null) => void): () => void
}
profileService {
  getProfile(): Promise<Profile>; updateProfile(patch: Partial<Profile>): Promise<Profile>
  uploadAvatar(file: File): Promise<{ avatar_url: string }>; requestAccountDeletion(): Promise<void>
}
productService {
  getProductBySlug(slug): Promise<Product>                       // NOT_FOUND if missing
  listProducts({ filters?: { category?, collection?, size?: string[], color?: string[], priceMin?: Money, priceMax?: Money, inStock?: boolean },
                 sort?: 'featured'|'newest'|'price_asc'|'price_desc'|'rating', page?: number }): Promise<{ items: ProductSummary[]; page: number; pageCount: number; total: number }>
  search(q: string, opts?: { page?: number; signal? }): Promise<{ items: ProductSummary[]; total: number }>
  getRelated(productId): Promise<ProductSummary[]>
  getAvailability(variantIds: string[]): Promise<Record<string, { available: number }>>
}
categoryService { listCategories(), getCategoryBySlug(slug), listCollections(), getCollectionBySlug(slug) }
contentService {
  getHomepageSections(), getArticles({ featured?, page? }), getArticleBySlug(slug),
  getNavigation(menuKey: string), getPage(slug), getAnnouncements(), getPublicSettings(): Promise<PublicSettings>
}
cartService {
  hydrate(session: Session|null): Promise<void>                  // guest -> account merge happens once, here
  add(variantId, qty): Promise<void>; setQty(variantId, qty): Promise<void>; remove(variantId): Promise<void>; clear(): Promise<void>
  quote(opts?: { couponCode?, pincode?, shippingMethod?, paymentMethod? }): Promise<Quote>   // ALWAYS calls quote_cart
  count(): number                                                // sync
  subscribe(handler): () => void                                 // also emits 'cart:changed'
}
wishlistService { hydrate(session), toggle(productId, variantId?), remove(productId), clear(), list(), has(productId): boolean, subscribe(handler) }
addressService  { list(): Promise<Address[]>, create(a), update(id, patch), remove(id), setDefault(id) }
couponService   { previewCoupon(code: string, cartLines: CartLine[]): Promise<Quote['coupon']> }   // preview only; the server is authoritative
checkoutService {
  startCheckout(): Promise<{ quote: Quote }>
  createOrder(idempotencyKey: string, input: { address: Address|string; shippingMethod; paymentMethod: 'online'|'cod'; couponCode?; captchaToken?; guestEmail? }): Promise<{ orderId: string; orderNumber: string; accessToken?: string }>
  startPayment(orderId: string): Promise<{ razorpayOrderId: string; keyId: string; amount_minor: Money; currency: 'INR' }>
  confirmPayment(orderId: string, paymentResult: unknown): Promise<{ confirmed: boolean }>   // asks the server to verify; never trusts the browser
  getOrderForConfirmation(orderNumber: string, accessToken?: string): Promise<Order>
}
orderService   { listMyOrders({ page? }), getMyOrder(id), cancelOrder(id, reason), trackOrder(orderNumber, contact), lookupGuestOrder(orderNumber, email, captchaToken?) }
returnService  { getEligibility(orderItemId): Promise<{ eligible: boolean; reason?: string; allowedTypes: string[] }>, submitRequest(input, idempotencyKey), listMyRequests() }
reviewService  { listForProduct(productId, { page? }), canReview(productId): Promise<boolean>, submit(input, idempotencyKey), edit(reviewId, patch) }
supportService { submitRequest(input, idempotencyKey), listMyRequests(), getThread(id), reply(id, body, idempotencyKey) }
```

**Admin services** (names reserved, signatures are written in Phases 7-8 when PART 7 is read):
`adminProductService, adminInventoryService, adminOrderService, adminReturnService, adminCustomerService, adminSupportService, adminPromotionService, adminContentService, adminAnalyticsService, adminNotificationService, adminAuditService, adminStaffService, adminSettingsService`.

---

## 5. Repositories and adapters (`src/repositories/`, `src/adapters/`), DRAFT, built in Phase 1-2

A repository is an **interface** (JSDoc typedef + contract tests in `tests/contract/`). An adapter implements it.
Services depend on repositories only. The Supabase implementations live in `src/adapters/backend/supabase/` and `src/adapters/storage/`.
Repository methods return plain data matching section 2 and throw `AppError` (adapters translate Supabase/Postgres errors; raw database messages never escape).

| Repository interface | Methods (all async) | Implemented by (adapter) |
|---|---|---|
| `AuthRepository` | signUp, signInWithPassword, signInWithOAuth, signOut, getSession, refresh, requestPasswordReset, updatePassword, onAuthStateChange, listMfaFactors | `backend/supabase` |
| `ProfileRepository` | get, update | `backend/supabase` |
| `CatalogRepository` | getProductBySlug, listProducts, search, getRelated, getAvailability, listCategories, getCategoryBySlug, listCollections, getCollectionBySlug | `backend/supabase` |
| `CartRepository` | load, replace, merge (authenticated users only; guests use `storage.js`) | `backend/supabase` |
| `WishlistRepository` | list, add, remove, clear | `backend/supabase` |
| `AddressRepository` | list, create, update, remove, setDefault | `backend/supabase` |
| `PricingRepository` | quoteCart(items, couponCode, pincode, shippingMethod, paymentMethod) | `backend/supabase` (calls SQL `quote_cart`) |
| `OrderRepository` | createOrder (Edge Function `create-order`), listMine, getMine, cancel, track, lookupGuest, getForConfirmation | `backend/supabase` |
| `PaymentGateway` | createPayment, verifyPayment | `payments/razorpay` (browser opens hosted checkout; secrets stay server-side) |
| `ReturnRepository` | getEligibility, submit, listMine | `backend/supabase` |
| `ReviewRepository` | listForProduct, canReview, submit, edit | `backend/supabase` |
| `SupportRepository` | submit, listMine, getThread, reply | `backend/supabase` |
| `ContentRepository` | getHomepageSections, getArticles, getArticleBySlug, getNavigation, getPage, getAnnouncements, getPublicSettings | `backend/supabase` |
| `FileStorageRepository` | upload, getPublicUrl, remove | `storage/supabase` |
| `EmailAdapter` | (server side only) send(templateKey, to, data) | `email/<provider>` inside Edge Functions |

---

## 6. Server-side contracts (Phase 1)

```
quote_cart(items jsonb, coupon_code text, pincode text, shipping_method text, payment_method text, customer_id uuid default null) returns jsonb
    -> the Quote shape in section 2. The ONLY place totals are calculated (PART 3.4).
transition_order(order_id, to_status, reason, actor)
    -> the ONLY way order_status changes; checks an allowed-transition table, writes order_events and audit_log; idempotent (PART 3.3).
create_order_tx(...)     (written, see 6d) called by Edge Function create-order; re-runs quote_cart inside the transaction, locks inventory, reserves stock,
                         snapshots items and address, one order per idempotency_key.
Edge Functions:  create-order, verify-payment, razorpay-webhook   (webhooks stored in payment_events with UNIQUE provider_event_id)
```

---

## 6b. Database contracts (Phase 1 steps 1-2), written, NOT yet run against a database

```
public.has_permission(p_permission text) returns boolean   -- STABLE, SECURITY DEFINER. True only for an ACTIVE staff member whose
                                                              role holds the permission AND whose JWT has aal = 'aal2' (TOTP verified).
public.is_staff() returns boolean                          -- same, for "any permission".
```
Permission keys (table `permissions`): catalog.view, catalog.manage, inventory.view, inventory.manage, orders.view, orders.manage,
payments.view, payments.reconcile, refunds.manage, returns.view, returns.manage, support.view, support.manage, reviews.moderate,
coupons.manage, shipping.manage, tax.manage, settings.manage, content.manage, analytics.view, customers.view, customers.manage,
staff.manage, audit.view, notifications.view.  Roles (fixed): owner, product_manager, order_manager, support_agent, content_manager, analyst.

Rules every repository/service must respect:
1. **Column names differ from the DRAFT shapes in section 2; the service maps them.** `products.base_price_minor` / `sale_price_minor` /
   `sale_start` / `sale_end` (effective price comes from quote_cart/a function, not from JS); `products.description_md` (Markdown; the
   service renders `description_html` through the sanitizer); `profiles.avatar_path` (not a URL; sign or build the URL in the adapter);
   images are `path_480/path_960/path_1600` + `width/height/alt_text`; `product_variants.price_override_minor`; `articles.body_md`,
   `cover_image_path`; `return_requests` belongs to an ORDER and lists items in `return_items` (the draft `ReturnRequest.order_item_id`
   is the first item).
2. **Never `select('*')` on `orders`.** The browser role cannot read `guest_access_token_hash`; name the columns.
3. **No exact stock for visitors.** `inventory` is staff-only; storefront `in_stock` comes from a function/view written in step 3.
4. **Browser writes are limited to:** profile (4 fields), addresses, wishlist, cart, deletion request (insert/cancel), and staff-managed
   catalog/content/coupon/shipping/settings tables. Everything else (orders, payments, refunds, returns, stock, reviews, tickets)
   is written only by server functions.
5. **Order numbers, invoice numbers and ticket numbers** have no default yet; step 3 supplies them (sequence-based). `formatOrderNumber()`
   in Phase 0 accepts 3-32 letters/digits/hyphens, matching the column CHECK `^[A-Z0-9-]{3,32}$` (upper-case only).
6. **Optimistic locking (D35):** tables with a `version` column (products, coupons, articles, content_pages, settings_public,
   settings_private) bump it on every UPDATE. Update with `... where id = $1 and version = $loaded`; zero rows changed => throw `CONFLICT_VERSION`.
7. **Storage paths.** Public buckets (`product-images`, `content-images`): any path. Private buckets: `<user_id>/<request_id>/<file>`
   (`avatars`: `<user_id>/<file>`). The request row must exist before an upload (create it through the server function first).
8. **Order state table.** `order_status_transitions(from_status, to_status, requires_reason, customer_allowed, is_request)` holds the
   PART 3.3 machine as data; `transition_order()` (step 3) reads it.
9. **Append-only:** `audit_log`, `order_events`, `inventory_movements` reject UPDATE/DELETE/TRUNCATE for every role.

---

## 6c. Pricing and stock function contracts (Phase 1 step 3A), written, NOT yet run by me

```
public.quote_cart(items jsonb, coupon_code text default null, pincode text default null, shipping_method text default null,
                  payment_method text default null, customer_id uuid default null) returns jsonb
    items = [{ "variant_id": uuid, "quantity": 1..100 }]  (max 50 lines; a repeated variant is merged; any other key, e.g. a price, is ignored)
    shipping_method: 'standard' (default) | 'express';  payment_method: 'online' (default) | 'cod'
    Call with POST (supabase-js .rpc() does): it records coupon-check hits. Callable by anon, authenticated, service_role.
    Signed-in callers: customer_id is ignored (auth.uid() is used). Only server code may pass customer_id.
public.reserve_stock(p_order_id uuid, p_items jsonb default null, p_expires_at timestamptz default null) returns jsonb
    -> { order_id, expires_at, items: [{ variant_id, quantity, result: 'reserved'|'already_active' }] }
       p_items null = use the order's own order_items. Order must be pending_payment, awaiting_confirmation or expired.
public.release_stock(p_order_id uuid, p_final_status text default 'released') returns jsonb   -- 'released' | 'expired'
    -> { order_id, released: <count>, status }
public.convert_stock(p_order_id uuid) returns jsonb
    -> { order_id, converted: <count>, already_converted: boolean }
    The three stock functions: EXECUTE only for service_role.
```
**Quote shape = section 2 `Quote`, plus these ADDITIVE fields (safe to ignore):**
`lines[].available_quantity` (number), `shipping.reason`, `shipping.cod_available`, `place_of_supply`, `setup_issues`.
* `lines[].issues`: `out_of_stock` | `insufficient_stock` | `unavailable`. `price_changed` is never produced by quote_cart (create_order_tx uses it).
  An `unavailable` line has empty name/color/size, costs nothing and is not in the totals. Checkout must refuse ANY line that has issues.
* `coupon`: `null` when no code was sent; else `{ code, valid, discount_minor, error_code? }`. `error_code`: COUPON_INVALID, COUPON_EXPIRED,
  COUPON_MIN_ORDER, COUPON_NOT_ELIGIBLE, COUPON_LIMIT_REACHED, COUPON_ALREADY_USED, COUPON_NOT_STARTED, plus **RATE_LIMITED**
  (more than 20 coupon checks in 10 minutes from one user/IP; the quote is returned without the discount).
* `shipping`: `{ method, charge_minor, estimated_min_days, estimated_max_days, serviceable, reason, cod_available }`.
  `serviceable` is true only when `reason` is null. `reason`: `pincode_required`, `invalid_pincode`, `not_serviceable`, `not_configured`, `cod_not_available`.
  Charges are 0 whenever it is not serviceable; checkout must refuse unless `serviceable` is true.
* `tax.breakup[]`: `{ tax_class, hsn_code, rate_bp, taxable_value_minor, tax_minor, cgst_minor, sgst_minor, igst_minor }`. Same state as the seller:
  cgst+sgst set, igst null. Different state: igst set. Unknown (no PIN or no `seller_state` setting): all three null.
* `setup_issues[]` (strings the OWNER must fix; checkout must refuse while non-empty): `tax_class_missing`, `shipping_not_configured`,
  `cod_charge_not_set`, `seller_state_not_set`.
* Totals: `subtotal_minor` counts only available lines; `total_minor = subtotal - discount_total + shipping.charge + cod_charge`.
  `tax.total_minor` is already INSIDE the prices.

**Settings keys the functions read (the owner sets them; none were invented):**
`settings_public.cod_charge_minor` (number, paise), `settings_public.seller_state` (text, exactly as written in `serviceable_pincodes.state`),
`settings_private.stock_reservation_minutes` (number; 30 if missing; allowed 1-1440).

**Error text.** Every database error starts with an application code: `VALIDATION_FAILED`, `NOT_FOUND`, `OUT_OF_STOCK`, `RESERVATION_EXPIRED`.
`OUT_OF_STOCK` also carries a JSON `detail` `{ variant_id, available, requested }`. Edge Functions map these to the standard error format
(`RESERVATION_EXPIRED` has no entry in the PART 3.7 list yet: map it to `OUT_OF_STOCK` or `SERVER_ERROR`; decided in step 4).

---

## 6d. Order, number, review and expiry function contracts (Phase 1 step 3B), written; tested on plain Postgres only, NOT yet on Supabase

All functions below: EXECUTE for `service_role` only. Errors start with a code (`VALIDATION_FAILED`, `NOT_FOUND`, `FORBIDDEN`, `OUT_OF_STOCK`,
`PRICE_CHANGED`, `CONFIG_MISSING`, `COUPON_*`, `RESERVATION_EXPIRED`); `OUT_OF_STOCK` and `PRICE_CHANGED` carry a JSON `detail`.
```
public.create_order_tx(p_idempotency_key uuid, p_items jsonb, p_customer jsonb, p_shipping_address jsonb, p_billing_address jsonb default null,
                       p_coupon_code text default null, p_shipping_method text default 'standard', p_payment_method text default 'online',
                       p_user_id uuid default null, p_guest_access_token_hash text default null, p_expected_total_minor bigint default null) returns jsonb
    p_items = [{variant_id, quantity}] (prices ignored).  p_customer = {name, email, phone}.
    p_shipping_address = {full_name, phone, line1, line2?, landmark?, city, state, pincode}; unknown keys are dropped; country is always India.
    -> { order_id, order_number, order_status, payment_method, total_minor, expires_at, already_exists }
    Same idempotency key => the same order with already_exists = true (same user only). Online: status pending_payment (payment row is created by the
    Edge Function). COD: a 'cod' payment row; status confirmed, or awaiting_confirmation when settings_private.cod_needs_staff_confirmation = true.
    Refuses: setup_issues (CONFIG_MISSING), not serviceable, any line with an issue, bad coupon (its COUPON_* code), wrong p_expected_total_minor (PRICE_CHANGED).
public.transition_order(p_order_id uuid, p_to_status text, p_reason text default null, p_actor_id uuid default null, p_actor_type text default 'system') returns jsonb
    p_actor_type: customer | staff | system | webhook.   -> { order_id, from_status, to_status, changed, requested }
    Repeating the current status => changed false. Customer: own order only (else NOT_FOUND), only customer_allowed moves; cancel of a PACKED order
    only records a request (requested true, order flagged). The Edge Function must check the staff permission before passing 'staff'.
    -> confirmed: convert_stock (RESERVATION_EXPIRED if nothing is held: re-reserve first), coupon 'redeemed'.  -> shipped: invoice number assigned.
    -> cancelled: reservation released, or sold stock put back (ledger reason 'adjustment', reference_type 'order_cancelled'); coupon freed;
       a paid order is flagged requires_attention (refund needed).  -> expired: reservation released as 'expired', coupon freed.
    Writes order_events: 'status_changed' (visibility customer, staff reasons NOT included) and, for staff reasons, 'status_reason' (visibility staff).
public.assign_invoice_number(p_order_id uuid) returns text        -- once per order, same number on repeat; transition_order calls it at 'shipped'
public.check_review_eligibility(p_product_id uuid, p_user_id uuid) returns jsonb
    -> { eligible, reason: null|'not_purchased'|'not_delivered'|'already_reviewed', order_item_id }   (the review-submit function inserts using that order_item_id)
public.release_expired_reservations(p_limit integer default 200) returns jsonb   -- the lazy release AND the cron job
    -> { expired, cancelled, released_only, skipped_paid }.  Edge Functions call it at the start of checkout.
```
Number formats: order `SF-<6+ digits>`, ticket `TK-<6+ digits>` (column defaults, nothing to pass), invoice `SF/<yyyy>-<yy>/<6 digits>` (e.g. `SF/2026-27/000001`).
`formatOrderNumber()` in the browser must accept them (letters, digits, hyphen only: the invoice number contains `/` but is NOT an order number).
Settings keys added: `settings_private.cod_confirmation_hours` (number, default 72 if missing; hold time for COD orders waiting for staff).
Audit: `audit_log.summary = {before:{...}, after:{...}}`, only changed safe fields. `audit_log.actor_id` comes from `auth.uid()`, else from `app.actor_id`.
Rating cache: `products.rating_avg` (null when no approved reviews) and `rating_count` are maintained by a trigger; never write them from code.

---

## 7. Page entry contract (Phase 2 onward)

Every real page has one entry module in `src/pages/` that calls `initPage({ protect?, permission? })` (`src/core/bootstrap.js`, Phase 2):
check config (Setup required screen if missing) -> render navbar as "pending" -> `authService.restore()` -> redirect to `/login?next=` if protected -> hydrate cart and wishlist -> render navbar/footer.
Protected pages also add a `pageshow` handler so the Back button after logout never shows a cached private page.

---

## 6e. Edge Function contracts (Phase 1 step 4), written; type-checked only, NOT yet deployed or run

**Wire format (every function).** Success: HTTP 200, a JSON object. Failure: `{ "error": { "code", "message", "details?" } }` with the status from `ERROR_STATUS` in `_shared/errors.ts`
(AUTH_REQUIRED 401, FORBIDDEN 403, NOT_FOUND 404, VALIDATION_FAILED 400, OUT_OF_STOCK/PRICE_CHANGED/CONFLICT_VERSION 409, COUPON_* 422, RATE_LIMITED 429, CONFIG_MISSING 503, NETWORK/PAYMENT_FAILED 502, SERVER_ERROR 500).
Default method POST; CORS only for sites in `ALLOWED_ORIGINS` / `SITE_URL` (off for `razorpay-webhook` and `send-email`). Every answer has an `x-request-id` header.

**Shared code (`supabase/functions/_shared/`).** `handle(handler, {methods?, cors?})`, `readJson(req)`, `readRawBody(req)`, `clientIp(req)` (http.ts); `requireUser`, `optionalUser`, `requirePermission(req, key)`, `hasPermission` (auth.ts);
`adminClient()`, `userClient(authHeader)` (clients.ts); `getEnv`, `requireEnv`, `allowedOrigins`, `razorpayConfigured` (env.ts); `enforceRateLimit(bucket, keyParts, max, windowSeconds)` (rate-limit.ts);
`AppError`, `fromDbError`, `toAppError`, `logError` (errors.ts); `parse*` input checks (validate.ts); `sha256Hex`, `hmacSha256Hex`, `timingSafeEqual`, `randomToken`, `hashToken` (crypto.ts);
`createRazorpayOrder`, `fetchRazorpayPayment`, `createRazorpayRefund`, `verifyCheckoutSignature`, `verifyWebhookSignature` (razorpay.ts); `startRazorpayPayment`, `confirmCapturedPayment`, `markPaymentFailed`, `flagAttention` (payments.ts);
`runAfterPaid` (after-paid.ts); `validateProductCsv`, `parseCsv`, `rupeesToMinor` (csv.ts); `emailConfigured`, `renderEmail`, `sendEmail`, `EmailSendError` (email.ts).

**Functions.** The exact input and output of each one is written in the comment at the top of its `index.ts`.
```
validate-coupon, create-order, start-payment, verify-payment, razorpay-webhook, lookup-guest-order, generate-order-token   (see their headers and DECISIONS_LOG P1-45 to P1-49)
admin-staff-actions   needs staff.manage.  { action: 'invite'|'add'|'set_role'|'disable'|'enable', email?, user_id?, role_key?, display_name? }  ->  { result: { user_id, role_key, is_active, changed } }
csv-import-validate   (writes nothing)  -> ImportCheck { ok, rows_read, products, variants, errors[], warnings[], truncated, preview[] }   (types in _shared/csv.ts)
create-refund         needs refunds.manage.  { order_id, reason, idempotency_key, payment_id?, amount_minor?, return_request_id? }
                      ->  { result: { refund_id, status: 'processed'|'processing', amount_minor, provider_refund_id, order_payment_status, replay } }
send-email            header x-worker-secret.  { limit?: 1..25 }  ->  { configured, claimed, sent, retried, failed, skipped }
```
**Database functions added in step 4 (server only, EXECUTE for service_role).**
```
edge_rate_limit(p_bucket, p_key_hash, p_max, p_window_seconds) returns jsonb { allowed, retry_after_seconds }            migration 002700
admin_staff_add(p_actor, p_user_id, p_role_key, p_display_name), admin_staff_set_role(p_actor, p_target, p_role_key),
admin_staff_set_active(p_actor, p_target, p_active)  -> jsonb { user_id, role_key, is_active, changed }                     migration 002800
refund_prepare(p_actor, p_order_id, p_payment_id, p_return_request_id, p_amount_minor, p_reason, p_idempotency_key) returns jsonb
    { refund_id, status, amount_minor, provider_refund_id, provider_payment_id, replay }                                      migration 002900
refund_finish(p_actor, p_refund_id, p_outcome 'processed'|'processing'|'failed', p_provider_refund_id, p_failure_reason) returns jsonb
    { refund_id, status, amount_minor, provider_refund_id, order_payment_status, changed }                                    migration 002900
email_outbox_claim(p_limit) returns jsonb array of { id, template, to_email, payload, attempts, related_order_id }           migration 003000
email_outbox_complete(p_id, p_outcome 'sent'|'retry'|'failed'|'skipped', p_error) returns jsonb { updated }                  migration 003000
```
**Email templates** (`email_outbox.template`, `payload` keys used): `order_placed` {order_number, amount_minor}; `payment_failed` {order_number}; `order_shipped` {order_number, courier_name, tracking_number}; `order_delivered` {order_number};
`return_update` {order_number, status_label, note}; `refund_processed` {order_number, amount_minor}; `support_reply` {ticket_number, body}. Use `dedupe_key` (e.g. `refund_processed:<refund id>`) so an email is never queued twice.

---

## 6f. Seed, Owner script and test contracts (Phase 1, steps 5-6), written; all passed (owner-reported)

* **Demo data:** every seeded row has `is_demo = true`. Real data is never marked demo. Remove demo data before launch by deleting rows where `is_demo` is true.
* **`provision-owner.sql`:** run once by hand, after the Owner has signed up. It is not part of any seed or migration.
* **Test files** (`supabase/tests/db/t00` to `t04`): paste into the Supabase SQL Editor of the DEVELOPMENT project. Result is always an error message: `ALL <n> CHECKS PASSED ...` (good) or `FAILED: <check> (got: ...)`. A file may add `(<k> ... SKIPPED: no customer account exists yet)`.
* **Facts the tests pin down (do not change without updating them):** sale price applies when `sale_start <= now < sale_end`; `ends_at <= now` is expired; `starts_at = now` is already valid; tax threshold is "above" (a price equal to the threshold uses the lower rate); free shipping from the threshold itself; percent coupons round down; tax is rounded half up; a repeated idempotency key returns the original order; `order_status_transitions` holds exactly 12 moves and delivered, cancelled and expired have no exits; `payment_events` is unique on (provider, provider_event_id); a Razorpay payment can be `paid` only with `signature_verified_at` and `paid_at`.

## 8. Shared components (Phase 2, files 040-053, 058-059), written; NOT run in a browser

All are named exports from `src/components/<file>.js`. They return DOM elements (never HTML strings). Anything a person sees as text is set as text, never parsed as HTML.

| Export | Signature | Returns / notes |
|---|---|---|
| `mountNavbar` | `(options?: { auth?: 'pending', session?, cartCount?, wishlistCount?, mount?, hero?, brandName?, menuKey? })` | `{ el }`. Needs `<header data-mount="navbar">`. Menu key `main`. |
| `mountFooter` | `(options?: { mount? })` | `{ el, ready: Promise }`. Needs `<footer data-mount="footer">`. Keys `footer`, `footer_legal`. |
| `createDrawer` | `({ id?, label, side?: 'left'\|'right', content?, onOpen?, onClose? })` | `{ el, open, close, isOpen, setContent, destroy }`; `lockScroll()`, `unlockScroll()` also exported. |
| `openModal` | `({ title, content, actions?, size?, dismissible?, onClose? })` | handle with `close(result)` and `closed` promise. |
| `confirmDialog` | `({ title, message, confirmLabel?, cancelLabel?, danger? })` | `Promise<boolean>`. `closeModal()` closes any open modal. |
| `toast` / `showToast` | `toast.success/info/warning/error(message, opts?)`, `toast.fromError(error)`, `toast.clear()`; `showToast(message, { type?, duration?, action? })` | `{ dismiss, el }`. Max 3 visible. |
| `icon` / `ICON_NAMES` | `icon(name, { label?, filled? })` | SVG element. |
| `breadcrumbs` | `(items: {label, href?}[], { label? })` | `<nav>`; last item is `aria-current="page"`. |
| `price` | `({ price_minor, compare_at_minor? }, { size?: 'md'\|'lg', showPercent? })` | Missing price shows "Price unavailable". |
| `productCard` / `setWished` | `(product: ProductSummary, { wished?, onWishlistToggle?, loading? })`; `setWished(button, product, wished)` | `<article>`; heart only when `onWishlistToggle` is given. |
| `createGallery` | `(images: {url, alt?}[], { index?, onChange?, onOpen? })` | `{ el, show, setImages, getIndex }`. |
| `createSizeSelector` | `(sizes: {value, label?, available?}[], { name?, legend?, value?, required?, onChange?, hint? })` | `{ el, getValue, setValue, setOptions, setError }`. |
| `createColorSelector` | `(colors: {value, label?, swatch?, available?}[], { name?, legend?, value?, required?, onChange? })` | same shape as the size selector. |
| `createQuantityStepper` | `({ value?, min?, max?, label?, disabled?, onChange? })` | `{ el, getValue, setValue, setMax, setDisabled }`; default max 100. |
| `createLoadMore` | `({ onLoadMore, label?, loadedLabel? })` | `{ el, update({page,pageCount,total,shown}), setLoading, setError }`. |
| `emptyState` / `errorState` / `skeleton` | `emptyState({ title, message?, action? })`; `errorState({ error?, title?, message?, onRetry? })`; `skeleton({ kind?: 'text'\|'block'\|'grid', lines?, count?, label? })` | elements. |
| `createFormField` | `({ label, name, type?, as?, value?, required?, hint?, autocomplete?, inputmode?, maxlength?, rows?, disabled?, options?, placeholder?, validate?, onInput? })` | `{ el, control, getValue, setValue, setError, validate, setDisabled }`. |

`components-test.html` is a developer page, not a public contract.

## 8b. Phase 3 changes and components (written; NOT run in a browser)

**Changed contracts (plan 008):**
* `listProducts(filters)` gains `fit?: string[]` (exact match on `products.fit`).
* `CatalogRepository` and `productService` gain `getFilterOptions(scope)`: scoped to the category or collection, same 500-product cap, returns `{ sizes, colors, fits, price: { min, max } }` with price in minor units. `productService.getFilterOptions` returns empty options if a repository lacks the method (memory adapter).
* `productService.search` takes only `q` and `page` (no sort, no filters).
* `productService` also exports `renderMarkdown(md)` (used by product.js for shipping/returns text).

**Components (`src/components/`):**
| Name | Call | Returns / notes |
|---|---|---|
| `createBuyBox` | `({ product, availability, search, cart, wishlist, getAvailability?, onColorChange?, onSelectionChange?, onBuyNow?, onSizeGuide? })` | `{ el, getSelection, getVariant, setColor, setAvailability, destroy }`. Add to cart and Buy Now stay `aria-disabled` until a size/colour is chosen and stock is loaded; stock is re-checked before adding. Never touches the address bar. |
| `createGallery` (in `pages/lib/product-gallery.js`) | `({ images, name })` | `{ el, setImages, getIndex, destroy }`. Images `[{ url, url_480?, url_1600?, alt?, width?, height? }]`. |
| `openLightbox` / `closeLightbox` | `({ images, index?, onClose?(lastIndex) })` | controller `{ el, close, show, getIndex }`. One open at a time; zoom, arrows, swipe, keyboard, focus trap. |
| `createFaqAccordion` | `(faqs, { heading?, allowMultiple? })` | `{ el, openAll, closeAll }`. FAQ `{ question, answer \| answer_md \| answer_html }` (answer_html is sanitised). Empty list gives a hidden section. |
| `createReviewsSection` | `({ ratingAvg, ratingCount, reviews, hasMore, loadMore?, canWrite, onWrite })` | `{ el }`. All text is set as text. |
| `hasSizeGuide` / `openSizeGuide` | `(sizeGuide)` | size guide modal. |
| `createListingToolbar`, `createFilterPanel`, `createQuickAdd` | services and callbacks are passed in (no data code) | filter panel and quick add use plain radio/checkbox groups built in the component. |
| Hero, editorial feed, announcement bar, home sections | see `src/components/home-sections.js` | section type -> renderer registry. |
| `share-links.js`, `article-card.js` | not seen by me | owner-reported. |

**Page-level contracts:**
* `/products/:slug`: `product.size_guide`, `product.faqs`, `product.material/fabric/fit/care`, `reviewService.listForProduct(productId, { page })` -> `{ items, page, pageCount }` (a plain array also works), `reviewService.canReview(productId)`, public settings `product_shipping_info_md` and `product_returns_info_md` (Markdown, optional). Buy Now goes to `/checkout?buy_now=<variantId>:<qty>` (D11, cart untouched).
* Listing URLs: `?q=` (search), `?sort=`, `?min=`/`?max=` (whole rupees; state holds minor units), `?size=`, `?color=`, `?fit=`, `?available=`, `?page=N` (shows pages 1..N).
* Collection aliases `/new-arrivals`, `/sale`, `/trending`, `/featured` use the route name as the collection slug, so a collection with that exact slug must exist.
* 404 page: `categoryService.listCategories()` items `{ slug, name, parent_id? }`.



## 8c. Phase 4 components and helpers (written; unit tests pass, pages NOT run in a browser)
Exports as listed by the owner's file check (6 Nov 2026).

**`components/password-field.js`**: `strengthText(password)`, `createPasswordField({...})`. Never logs the value.
**`components/captcha.js`**: `createCaptcha({ siteKey } = {})`. No key: no widget and no fake token.
**`components/auth-forms.js`**: `RESEND_SECONDS` (60), `loginErrorText(error)`, `createLoginForm({ auth, onSignedIn, forgotHref, captcha })`, `createSignupForm({ auth, onSignedUp, captcha })`, `createForgotForm({ auth, captcha })`, `createCheckInbox({ email, onResend, changeHref, captcha })`, `createGoogleButton({ auth, next, label })`, `createNewPasswordForm({ auth, onDone })`.
**`pages/lib/cart-view-state.js`** (pure): `MAX_LINE_QUANTITY` (100), `COUPON_MESSAGES`, `couponMessage(code)`, `couponStatus(quote)`, `lineNotice(line)`, `maxQuantityForLine(line)`, `checkoutBlockers(quote)`, `blockerMessage(reasons)`, `shippingRow(quote, pincode)`, `taxRow(quote, pincode)`, `priceChangeMessage(change, format)`, `priceChangesByVariant(quote)`.
**`components/cart-line.js`**: `createCartLine({ line, display, notice, priceChange, formatMoney, onQuantity, onRemove })`. `display` is `{ image_url, slug }` from `productService.getVariantDisplay`.
**`components/order-summary.js`**: `createOrderSummary({ formatMoney, checkoutHref, shopHref, onApplyCoupon, onRemoveCoupon, onCheckPin })`.
**`productService.getVariantDisplay(variantIds)`** returns `{ [variantId]: { image_url, slug } }`; the catalog repository has the matching method. A quote line has no picture or link, so the cart page needs it.
**`pages/lib/wishlist-view.js`** (pure): `WISHLIST_SORTS` (`recent`, `price_asc`, `price_desc`), `cleanSort`, `sortCards`, `filterCards(cards, filters)`, `applyView(cards, { sort, filters })`, `priceBounds`, `missingIds(ids, cards)`, `hasActiveFilters`.
**`components/wishlist-card.js`**: `createWishlistCard(product, { onMoveToCart, onRemove })`, `createUnavailableCard(productId, { onRemove })`.

Used, not changed: `cartService` (merges guest cart, caps to stock, syncs tabs, reports `price_changes`), `wishlistService.list()` (product cards only, no category, no unavailable ids), `router.js` `safeNextPath` / `buildLoginUrl`.
Still ASSUMED (unchecked): `createQuantityStepper` onChange receives the new number; `price.js`, `quantity-stepper.js`, `core/a11y.js` (`announce`) and `core/money.js` (`formatMoney`) have the documented names.

## 8d. Phase 5 contracts (written; NOT run). For exact function names of the earlier Phase 5 files, read the header comment of each file.
**Edge Function `get-order-by-token`** (new). Input JSON `{ order_number, access_token }`. Output `{ order }` (customer-safe order JSON, same shape as `lookup-guest-order`). Errors: VALIDATION_FAILED (bad order number), NOT_FOUND (no such order OR wrong token OR token shorter than 16 or longer than 200 characters), RATE_LIMITED. Limits: 30 per 15 minutes per IP (`guest-token-ip`), 20 per hour per order number (`guest-token-order`). No CAPTCHA. Uses `findOrderForCaller` and `customerOrderJson` from `_shared/order-access.ts`.
**OrderRepository.getForConfirmation(orderNumber, accessToken, opts)** (changed). Signed-in owner: read through RLS first. Otherwise, with a non-empty accessToken: calls `get-order-by-token` and returns `data.order` unchanged. Otherwise NOT_FOUND. No longer throws "not available yet".
**OrderRepository.startPayment / razorpay adapter verifyPayment**: verifyPayment now also sends the guest access token to `verify-payment`.
**`_shared/after-paid.ts`**: `afterPaidSteps` = `customer_email`, `admin_notification`, `clear_cart`; `WAITING_STEPS` is now empty; `runAfterPaid(input)` still returns `{ done, failed, waiting }`. Writes: `email_outbox` (template `order_placed`, payload `{ order_number, amount_minor }`, dedupe_key `order_placed:<orderId>`), `notifications` (type `order_paid` or `order_paid_attention`, severity info or warning, required_permission `orders.view`), deletes `cart_items` of the order's variants for the order's user.
**Buy Now** (`buy-now-service.js`): quote and create an order from one explicit line, same checks as `checkoutService`; never reads or changes the cart. `checkout-source.js` gives the page one interface (cart or Buy Now): quote, createOrder, finish.
**New pure helpers and components** (checkout-state, guest-order-access, payment-flow, reservation-timer, order-view, address-form, shipping-options, payment-methods, checkout-summary, order-details): see each file's header comment for exports.

**Phase 5 additions (6 Nov 2026).** `create-order` (changed): for `payment_method = 'cod'` it also upserts one `email_outbox` row (`template 'order_placed'`, `to_email` = the customer email, `related_order_id`, `payload { order_number, amount_minor }`, `dedupe_key 'order_placed:<order_id>'`). A queue failure is logged and never fails the order. The online path still queues the same row from `after-paid.ts`; the shared dedupe key means one email per order. `orders.js` (changed): `getForConfirmation` and `lookupGuest` both convert the server's raw columns to the app's order shape. `createCheckoutSummary().update({ display })`: if a picture cannot load, the line shows the empty placeholder.

## 8e. Phase 6 contracts (written; NOT run)
- Section modules: `export render({ shell, session, params })` in `src/pages/account/*.js`.
- `createReturnFlow({ order, formatMoney, onDone, reasons?, uploadEvidence? }) -> { el }`; sends `returnService.submitRequest({ orderId, ...buildSubmission(state), evidencePaths }, uuidKey)`.
- `supportService.submitRequest(toSupportPayload(clean) + captchaToken/attachmentPaths, uuidKey)`; `reviewService.submit/edit({ productId, rating, title, body }, uuidKey)`; `profileService.requestAccountDeletion(reason) -> { requestId, status, requestedAt, created }`. Keys are `crypto.randomUUID()`.
- Edge Functions: cancel-order `{ order_id, reason }`, submit-return, submit-review, submit-support, reply-support, request-account-deletion (see each file header).
- `footer.js` exports also `POLICY_PAGE_SLUGS`; `mountFooter` unchanged.
- Content slugs: about-us, shipping-policy, returns-policy, privacy-policy, terms-and-conditions.

## 8f. Phase 7 contracts (admin foundation; written; main pages seen working in a browser, owner-reported 10 Nov 2026)

**Who-am-I shape (P7-22):** `adminAccessService.whoAmI()` and `auth.whoAmI()` return camelCase `{ isStaff, roleKey, displayName, permissions[] }`. The database function `admin_whoami()` returns snake_case (`is_staff`, `role_key`, `display_name`, `permissions`); only `auth.js` converts. `mountAdminLayout({ ctx })` reads `ctx.who` in the camelCase form.

**Admin repository methods** (all on `getRepos().auth`, merged in `adapters/backend/supabase/index.js`; names are unique, no clash with the auth methods):
```
getDashboardSummary({ from, to, includeDemo })   getDashboardAttention({ includeDemo })        admin-analytics.js
listAdminNotifications({ limit, offset }) -> { rows, total }      countUnreadAdminNotifications() -> number
markAdminNotificationsRead(ids)   markAllAdminNotificationsRead()   resolveAdminNotification(id)   admin-notifications.js
listAdminAuditLog({ page, pageSize, sortBy, sortDir, search, entityType, action, fromIso, toIso }) -> { rows, total }   admin-audit.js
getAdminSelfId() -> string|null   listAdminStaff({ page, pageSize, sortBy, sortDir, search, role, status }) -> { rows, total }
runAdminStaffAction({ action, ... }) -> { user_id, role_key, is_active, changed }                        admin-staff.js
```
**Admin services** (throw `AppError`, never return `{error}`):
```
adminAnalyticsService.getSummary({ range:{from,to}, includeDemo }) / .getAttention({ includeDemo })
adminNotificationService.list({ limit? }) -> { items, total } / .unreadCount() / .markRead(ids) / .markAllRead() / .dismiss(id)
adminAuditService.list(query) -> { rows, total }       query = toQuery(state); sort fields occurred_at | action | entity_type; filters entityType, action, from, to
adminStaffService.list(query) -> { rows, total } / .getSelfId() / .invite({ email, role_key, display_name? }) / .add({ user_id, role_key, display_name? })
                  / .setRole(userId, roleKey) / .setActive(userId, active)      sort fields display_name | created_at | is_active; filters role, status
```
**Table contract.** `createDataTable({ columns, fetchPage, caption, filters, bulkActions, ... })`: `fetchPage(query)` must return `{ rows, total }` with `query = toQuery(state)`; the service must allow-list `sortBy` and filter keys. Filter values reach the service as strings; date filters are `YYYY-MM-DD` in India time.

**Layout contract.** `mountAdminLayout({ ctx, title, breadcrumbLabel?, root? })` -> `{ content, main, topbarExtras, bell, setTitle, setBreadcrumbLabel, setActions }`. `bell` is `{ refresh, destroy }` or `null` (no `notifications.view`).

**Shapes.** Notification: `{ id, type, title, body, severity, severityLabel, isRead, isResolved, isDemo, createdAt, href }`. Audit row: `{ id, occurredAt, actorRole, actorId, actorShort, action, actionLabel, entityType, entityLabel, entityId, entityShort, changes:[{field,before,after}], isDemo }`. Staff row: `{ userId, displayName, name, roleKey, roleName, isActive, disabledAt, createdAt }`.

**Edge Function used by the browser:** `admin-staff-actions` through `supabase.functions.invoke`; a non-2xx answer is turned into `AppError(code, message, details)` from the standard error body.
**Database access used by Batch 5 (RLS, migrations 001200, 001400, 001600):** `notifications` read/update (`notifications.view` AND the row's `required_permission`; only `is_read, read_by, read_at, resolved_at` may change); `audit_log` read only (`audit.view`); `staff_members` read (own row, or `staff.manage`); `roles` read (any staff).

## 8g. Phase 8-A contracts (categories, collections, navigation; services and database RUN-tested by t07, pages NOT run in a browser)

**Repository methods** (all on `getRepos().auth`): categories `listAdminCategories, getAdminCatalogUsage, saveAdminCategory, reorderAdminCategories, deleteAdminCategory, listAdminCategoryProductIds, setAdminCategoryProducts, getAdminProductsByIds, searchAdminProducts`; collections `listAdminCollections, saveAdminCollection, reorderAdminCollections, deleteAdminCollection, listAdminCollectionProductIds, setAdminCollectionProducts`; navigation `listAdminMenus, saveAdminMenu, listAdminMenuItems, saveAdminMenuItem, deleteAdminMenuItem, reorderAdminMenuItems`. The SQL function names are in the header of migration 20261111000100.

**adminCatalogService** (throws `AppError`): `listCategories() -> { rows, tree, usage }`, `listCollections() -> { rows }` (rows add `product_count`, `is_alias`, `visibility`), `saveCategory(input)`, `saveCollection(input)`, `setCategoryActive(id, active, expectedUpdatedAt?)`, `setCollectionActive(...)`, `reorderCategories(orderedIds, parentId?)`, `reorderCollections(orderedIds)`, `deleteCategory(id)`, `deleteCollection(id)`, `getCategoryProducts(id)`, `getCollectionProducts(id)`, `setCategoryProducts(id, ids)`, `setCollectionProducts(id, ids)`, `searchProducts(text)`. Edits send `expected_updated_at`; a clash gives `CONFLICT_VERSION`. Validation errors: `AppError('VALIDATION_FAILED', message, { errors: { field: message } })`; pages read `error.details.errors` (assumed property name, see P8-9).

**adminNavigationService**: `listMenus()`, `saveMenu({ id, name })`, `listItems(menuId) -> { rows, tree }`, `saveItem(menuId, input)`, `setItemActive(id, active)`, `deleteItem(id)`, `reorderItems(menuId, orderedIds, parentId?)`.

**Component** `createSortedTree({ labelKey?, getMeta?, rowButtons?, onMove?, canManage?, emptyText?, ariaLabel? })` -> `{ el, render(tree) }` (`src/admin/components/sorted-tree.js`). `rowButtons(row, level)` returns `[{ label, onClick, danger?, aria? }]`; `onMove(orderedIds, parentId)` saves one sibling group.

**Page keys:** `data-page="admin-categories"`, `admin-collections`, `admin-navigation`. Permissions: categories and collections `catalog.view` or `catalog.manage` (buttons only with `catalog.manage`); navigation `content.manage`.

## Phase 8-B: Products (admin)

**adminProductService** (throws `AppError`; the database checks `catalog.view` / `catalog.manage`):
`list(query) -> { items, total }` (items add `state`, `price_minor`, `discount_percent`, `variant_count`, `thumb`); query = `{ page, pageSize, search, status: 'all'|'draft'|'published'|'archived'|'scheduled', categoryId?, sort: { field, direction } }`, sort fields `name, base_price_minor, status, updated_at, created_at`;
`getReference() -> { taxClasses, sizeGuides, categories, collections }`; `getForEdit(id) -> { id, version, product, form, colors, variants, images, faqs }`;
`save({ id?, version?, form, colors?, variants?, images?, faqs? }) -> { id, version, created, variants }` (VALIDATION_FAILED with `details.errors = { product, colors, variants, images, faqs }`; CONFLICT_VERSION when someone saved first; a part left out is not changed);
`uploadImage(productKey, { 480, 960, 1600 }) -> { key, path_480, path_960, path_1600 }`, `discardUploads(paths)`, `imageUrl(path)`;
`duplicate(id)`, `archive(id, version)`, `restore(id, version)`, `publish(id, version)`, `remove(id, version) -> { id, mode: 'hard'|'soft' }`;
`bulk(ids, action, params) -> { updated }` (action keys of `product-bulk.js`: publish, unpublish, archive, restore, change_category, price_percent, discount_percent, clear_discount; at most 200), `deleteMany(ids)`;
`searchProducts(text)`, `getProductsByIds(ids)`; `templateCsv()`, `exportCsv(filter) -> CSV text`, `previewImport(text) -> { ok, rows_read, products, variants, errors, warnings, truncated, preview }` (Edge Function `csv-import-validate`, body `{ csv }`, answer `{ result }`), `importProducts(text) -> { ok, errors, products, variants }`.

**Form values** (what `save` takes in `form`): `name, slug, short_description, description_md, status, publish_at, base_price, sale_price, sale_start, sale_end, tax_class_id, fit, fabric, care, size_guide_id, meta_title, meta_description, category_ids, collection_ids, related_ids` (prices in rupees text, dates from datetime-local boxes). Colours `{ id?, name, slug, swatch_hex }`; variants `{ id?, sku, color (colour slug), size, price, weight_grams, opening_stock, is_active }`; images `{ id?, color, path_480, path_960, path_1600, width, height, alt_text }`; faqs `{ question, answer_md, is_published }`.

**Repository methods** (on `getRepos().auth`): `listAdminProducts, getAdminProduct, saveAdminProduct, duplicateAdminProduct, setAdminProductStatus, deleteAdminProduct, bulkAdminProducts, importAdminProducts, exportAdminProducts, previewAdminProductImport, listAdminTaxClasses, listAdminSizeGuides`; on `getRepos().storage`: `uploadAdminProductImage, removeAdminProductImages, getAdminProductImageUrl`. SQL functions: `admin_product_save`, `admin_product_duplicate`, `admin_product_set_status`, `admin_product_delete`, `admin_products_bulk`, `admin_products_import_commit`.

**Components:** `createProductImport({ onDone }) -> { open, close }`; the form sections `createBasicsSection({ ref, form, isNew })`, `createPricingSection({ ref, form })`, `createVariantsSection({ colors, variants, onColorsChange })`, `createImagesSection({ productKey, images, colors })`, `createDetailsSection({ ref, form, faqs, related, selfId })`, each returning `{ el, getValue(), setErrors(...) }`; `createCheckGroup(...)`; `downloadTextFile(name, text, type)`.

**Page keys:** `data-page="admin-products"`, `admin-product-create`, `admin-product-edit` (edit takes `?id=`). Permissions: products list `catalog.view` or `catalog.manage` (buttons only with `catalog.manage`); create and edit `catalog.manage`.

## 8h. Phase 8-C contracts (inventory; database RUN-tested by t09, page NOT run in a browser)

**Repository methods** (on `getRepos().auth`): `listAdminInventory(query) -> { total, counts: { all, low, out }, rows }`, `exportAdminInventory(query) -> rows` (at most 5000), `getAdminInventoryHistory(variantId, { page, pageSize }) -> { variant, total, rows }`, `adjustAdminInventory({ variantId, mode, quantity, reason, note, expectedOnHand }) -> { variant_id, on_hand, reserved, available, delta, movement_id }`, `setAdminInventoryThreshold(variantId, n) -> { variant_id, low_stock_threshold }`, `listAdminInventoryStockouts({ days, minCount, limit })`. SQL functions: `admin_inventory_adjust`, `admin_inventory_set_threshold`, `admin_inventory_list`, `admin_inventory_history`, `admin_inventory_stockouts`.

**adminInventoryService** (throws `AppError`): `list(query)` with `query = { page, pageSize, search, filter: 'all'|'low'|'out', sort: { field, direction } }`, sort fields `product, sku, color, size, on_hand, reserved, available, threshold, updated_at`; `history(variantId, opts)`; `adjust({ variantId, mode: 'add'|'remove'|'set', quantity, reason, note?, expectedOnHand? })` (VALIDATION_FAILED with `details.errors = { mode, quantity, reason, note }`; CONFLICT_VERSION when the stock changed after the page loaded); `setThreshold(variantId, n)` (0 = warning off); `stockouts(opts)`; `exportRows(query)`.

**Row** (list): `variant_id, product_id, product_name, product_slug, sku, color, size, is_active, on_hand, reserved, available, low_stock_threshold, updated_at, status ('out'|'low'|'ok')`. **History row:** `id, delta, reason (ledger reason), reason_key (the admin key, or the ledger reason), note, actor_id, actor_name, reference_type, reference_id, created_at`.

**Reasons.** Admin keys `restock, correction, damaged, lost, other` ("other" needs a note) are stored in `inventory_movements.reference_type` as `admin_<key>` and mapped to the ledger reason: restock, lost, other -> `adjustment`; correction -> `correction`; damaged -> `damage`. Sales (`sale`), return restocks (`return_restock`) and opening stock (`initial`) keep their own reasons.

**Components:** `createInventoryAdjust({ onDone }) -> { open(row), close() }`, `createInventoryHistory() -> { open(row), close() }`, `createStockoutPanel({ days? }) -> { el, load() }`.

**Page key:** `data-page="admin-inventory"`. Permissions: page `inventory.view` or `inventory.manage`; the Change stock button and the database writes need `inventory.manage`.

## 8i. Phase 8-D contracts (orders; database RUN-tested by t10, pages NOT run in a browser)

**order-model.js:** `ORDER_STATUS_LABELS`, `PAYMENT_STATUS_LABELS`, `STAFF_MOVES`, `ORDER_FILTERS` (13), `ORDER_SORT_FIELDS`, `REASON_MIN` 5, `REASON_MAX` 500, `NOTE_MAX` 1000, `orderStatusLabel(s)`, `paymentStatusLabel(s)`, `cleanFilter(v)`, `cleanSortField(v)`, `allowedNextStatuses(order)`, `needsReason(to)`, `validateStatusChange(order, to, reason)`, `validateTracking({carrier,number,url})`, `validateNote(text)`, `canEditTracking(order)`, `canManageOrders(permissions)`, `orderAlerts(row)`.
**orders-csv.js:** `ORDER_CSV_COLUMNS`, `rupees(minor)`, `safeCell(v)`, `ordersCsv(rows)`.
**adminOrderService:** `list(query) -> { total, counts, rows }`, `exportRows(query) -> rows (max 5000)`, `get(id) -> { order, items, events, payments, refunds, returns }`, `markViewed(id)`, `changeStatus({ orderId, toStatus, reason?, order? })`, `setTracking({ orderId, carrier, number, url? })`, `addNote(orderId, note)`. Validation errors: `VALIDATION_FAILED` with `details.errors`.
**Database:** `admin_orders_list(p_query jsonb)`, `admin_order_get(p_order_id)`, `admin_order_mark_viewed(p_order_id)`, `admin_order_change_status(p_order_id, p_to_status, p_reason)`, `admin_order_set_tracking(p_order_id, p_carrier, p_number, p_url)`, `admin_order_add_note(p_order_id, p_note)`. Notes are `order_events` rows with `event_type = 'internal_note'`, text in `reason`, visibility `staff`. Tracking writes a `tracking_updated` event with visibility `customer`.
**List row fields:** id, order_number, placed_at, customer_name, contact_email, item_count, total_minor, order_status, payment_status, payment_method, requires_attention, is_new, has_open_return, has_pending_refund. (No subtotal, discount, shipping, COD charge or shipping method: those CSV columns are empty.)
**Components:** `createOrderActions({ order, onChanged }) -> { el, update(order) }`, `createOrderTimeline(events) -> { el, update(events) }`.
**Page keys:** `data-page="admin-orders"`, `data-page="admin-order-details"` (URL `?id=ORDER_ID`). Permissions: page `orders.view`; buttons and writes need `orders.manage`.

## 8j. Phase 8-E contracts (returns and refunds; database RUN-tested by t11, pages NOT run in a browser)

**return-model.js:** `RETURN_STATUS_LABELS`, `REQUEST_TYPE_LABELS`, `STAFF_MOVES`, `OPEN_STATUSES`, `RETURN_STATUS_FILTERS`, `REQUEST_TYPE_FILTERS`, `RETURN_SORT_FIELDS` (`created_at, order_number, customer, status, request_type`), `REASON_MIN` 5, `REASON_MAX` 500, `NOTE_MAX` 1000, `returnStatusLabel`, `requestTypeLabel`, `cleanStatusFilter`, `cleanTypeFilter`, `cleanSortField`, `allowedNextStatuses(request)`, `needsReason(to)`, `validateDecision(request, to, reason)`, `canReceiveItem(request)`, `canStartRefund(request, refundableMinor)`, `refundableMinor(order, refunds)`, `parseRupees(text)`, `validateRefund({ amountText, reason }, maxMinor)`, `validateNote(text)`, `canManageReturns(perms)`, `canManageRefunds(perms)`, `windowWords(deliveredAt, requestedAt, windowDays)`.
**returns-csv.js:** `RETURN_CSV_COLUMNS`, `rupees(minor)`, `safeCell(v)`, `returnsCsv(rows)`.
**adminReturnService:** `list(query) -> { total, counts, rows }`, `exportRows(query) -> rows (max 5000)`, `get(returnId) -> { request, order, items, events, refunds, payments, window_days, refundable_minor }`, `changeStatus({ returnId, toStatus, reason?, request? })` (toStatus: under_review, approved, rejected, closed), `markReceived({ returnId, items: [{ returnItemId, condition }] })` (condition: unopened, good, damaged, not_as_described), `startRefund({ returnId, amountText, reason, idempotencyKey, refundableMinor }) -> { refund_id, status: 'processed'|'processing', amount_minor, provider_refund_id, order_payment_status, replay }`, `addNote(returnId, note)`. Validation errors are `AppError('VALIDATION_FAILED', msg, { errors })`.
**Database:** `admin_returns_list(p_query jsonb)`, `admin_return_get(p_return_id)`, `admin_return_change_status(p_return_id, p_to_status, p_reason)`, `admin_return_mark_received(p_return_id, p_items jsonb)`, `admin_return_refund_begin(p_return_id)`, `admin_return_refund_abort(p_return_id)`, `admin_return_add_note(p_return_id, p_note)`. Allowed review steps: submitted -> under_review | rejected; under_review -> approved | rejected; approved | rejected | item_received | refunded -> closed. Rejecting needs a reason of 5 to 500 characters.
**List row fields:** id, order_id, order_number, customer_name, contact_email, created_at, request_type, status, reason_code, item_count, requested_amount_minor, approved_amount_minor, has_pending_refund. **Counts keys:** all, open, submitted, under_review, approved, rejected, item_received, refund_processing, refunded, closed.
**Components:** `createReturnActions({ data, canReturns, canRefunds, onChanged }) -> { el, update(data) }`.
**Page keys:** `data-page="admin-returns"`, `data-page="admin-return-details"` (URL `?id=RETURN_ID`). Permissions: page `returns.view`; review, item received and notes need `returns.manage`; the refund needs `refunds.manage`. Unverified: the `nav-config.js` permission keys for these two pages.

## 8k. Phase 8-F contracts (customers; database RUN-tested by t12, pages written and NOT run in a browser)

**customer-model.js:** `ACCOUNT_STATUS_LABELS`, `CUSTOMER_STATUS_FILTERS` (active, restricted, disabled, deletion_requested, new_30d, has_orders, no_orders), `CUSTOMER_FILTER_LABELS`, `CUSTOMER_SORT_FIELDS` (`created_at, name, email, order_count, lifetime_value, last_order_at`), `STATUS_MOVES`, `REASON_MIN` 5, `REASON_MAX` 500, `NOTE_MAX` 1000, `NAME_MAX` 100, `accountStatusLabel`, `cleanStatusFilter`, `cleanSortField`, `allowedNextStatuses(customer)`, `needsReason(to)`, `validateStatusChange(customer, to, reason)`, `validateNote(text)`, `validateProfileEdit({ name, phone })`, `canViewCustomers(perms)`, `canManageCustomers(perms)`, `customerDisplayName(row)`, `customerAlerts(row)`, `lifetimeValueWords(minor)`. The validators return `{ ok, errors: string[], value? }` (NOT `{ valid, errors: {} }` like order-model); the service turns the list into `{ field: message }`.
**customers-csv.js:** `CUSTOMER_CSV_COLUMNS`, `rupees(minor)`, `safeCell(v)`, `indiaDate(iso)`, `customersCsv(rows)`.
**adminCustomerService:** `list(query) -> { total, counts, rows }`, `exportRows(query) -> rows (max 5000)`, `get(customerId) -> { customer, addresses, orders, returns, tickets, deletion_requests, events }`, `updateProfile({ customerId, name, phone? }) -> { customer_id, name, phone, changed }`, `addNote(customerId, note) -> { customer_id, event_id }`, `changeStatus({ customerId, toStatus, reason?, customer? }) -> { customer_id, from_status, to_status, changed }` (toStatus: active, restricted, disabled). Validation errors: `AppError('VALIDATION_FAILED', msg, { errors })` with keys `name`, `phone`, `note`, `status`, `reason`.
**Repository methods (on `getRepos().auth`):** `listAdminCustomers`, `exportAdminCustomers`, `getAdminCustomer`, `updateAdminCustomerProfile({ customerId, name, phone })`, `addAdminCustomerNote(customerId, note)`, `setAdminCustomerStatus({ customerId, toStatus, reason })`.
**Database:** `admin_customers_list(p_query jsonb)`, `admin_customer_get(p_customer_id)`, `admin_customer_update_profile(p_customer_id, p_name, p_phone)`, `admin_customer_add_note(p_customer_id, p_note)` (browser, permission-checked); `admin_customer_set_status_for(p_actor, p_customer, p_to, p_reason)` (service role only). Query keys: `search, filter, sort, direction, page, page_size`. Table `customer_events` (`event_type` note | status_change | profile_edit) is closed to the browser. Customers cannot change their own `account_status` (guard trigger).
**Edge Function:** `admin-customer-actions` with `{ action: 'set_status', customer_id, to_status, reason? }` -> `{ result: { customer_id, from_status, to_status, changed } }`. Needs `customers.manage`.
**List row fields:** id, name, email, phone, created_at, account_status, order_count, lifetime_value_minor, last_order_at, deletion_requested, has_open_return, has_open_ticket. **Counts keys:** all, active, restricted, disabled, deletion_requested, new_30d, has_orders, no_orders.
**Components / page keys:** `createCustomerActions({ data, canManage, onChanged }) -> { el, update(data) }` (src/admin/components/customer-actions.js); `data-page="admin-customers"`, `data-page="admin-customer-details"` (URL `?id=CUSTOMER_ID`). The list page filter key is `status` (values: the `CUSTOMER_STATUS_FILTERS` words); the page passes both `filter` and `filters.status` to the service. Details page also reads `customer.email_confirmed`, `last_sign_in_at`, `marketing_opt_in`, `status_reason`, `status_changed_at`, `is_staff`, `is_demo`, `anonymized_at` from `admin_customer_get`. Permissions: page `customers.view`; edit, note and status need `customers.manage`.

---

## 8l. Phase 8-G contracts (support inbox; database RUN-tested by t13, pages written and NOT run in a browser)

**support-model.js:** `SUPPORT_STATUS_LABELS` (open, pending_staff, pending_customer, resolved, closed), `SUPPORT_PRIORITY_LABELS` (low, normal, high), `SUPPORT_CATEGORY_LABELS` (general, order, payment, shipping, return, product, account, other), `SUPPORT_STATUS_FILTERS` (unresolved, open, pending_staff, pending_customer, resolved, closed, unassigned, mine), `SUPPORT_FILTER_LABELS`, `SUPPORT_CATEGORIES`, `SUPPORT_PRIORITIES`, `SUPPORT_SORT_FIELDS` (last_message_at, created_at, ticket_number, name, status, priority, category), `STATUS_MOVES`, `NOTE_MAX` 2000, `REPLY_MIN` 2, `REPLY_MAX` 5000, `supportStatusLabel`, `priorityLabel`, `categoryLabel`, `cleanStatusFilter`, `cleanCategoryFilter`, `cleanSortField`, `allowedNextStatuses(request)`, `validateStatusChange`, `validatePriority`, `validateAssignee`, `validateNote`, `validateReply` (each `{ ok, errors[], value? }`), `canViewSupport`, `canManageSupport`, `requestDisplayName`, `ageDays`, `requestAlerts`, `emailStatusLabel`, `authorLabel`.
**support-csv.js:** `SUPPORT_CSV_COLUMNS`, `safeCell`, `indiaDate`, `supportCsv(rows)`.
**adminSupportService:** `list(query) -> { total, counts, rows }`, `exportRows(query) -> rows (max 5000)`, `get(requestId) -> { request, order, messages, assignees }`, `assign({ requestId, assigneeId })`, `setPriority({ requestId, priority, request? })`, `changeStatus({ requestId, toStatus, request? })`, `addNote(requestId, note)`, `reply({ requestId, text }) -> { request_id, message_id, status, email_status: 'queued' | 'not_sent' }`. Validation errors: `AppError('VALIDATION_FAILED', msg, { errors })` with keys assignee, priority, status, note, reply.
**Edge Function:** `admin-support-reply` with `{ request_id, text }` -> `{ result: { request_id, message_id, status, email_status } }`. Needs `support.manage`; no idempotency key, so the page switches the button off while sending.
**Row fields used by the pages:** ticket_number, created_at, name, email, category, subject, status, priority, assignee_name, assigned_to, order_number, last_message_at, is_guest. **Counts keys read by the list cards:** unresolved, pending_staff, unassigned, mine (a missing key shows a dash).
**Components / page keys:** `createSupportActions({ data, canManage, onChanged }) -> { el, update(data) }` (src/admin/components/support-actions.js); `data-page="admin-requests"`, `data-page="admin-request-details"` (URL `?id=REQUEST_ID`). List filter keys: `status` (the `SUPPORT_STATUS_FILTERS` words) and `category`. Nav keys `requests` and `request-details` already exist in nav-config.js (support.view).

## 8m. Phase 8-H contracts (coupons; database RUN-tested by t14, pages written and NOT run in a browser)
**Database functions** (all need `coupons.manage`; errors start with FORBIDDEN, NOT_FOUND, VALIDATION_FAILED or CONFLICT_VERSION): `admin_coupons_list(p_query jsonb) -> { total, counts, rows }` (query keys: search, filter, sort, direction, page, page_size; counts keys: all, active, scheduled, expired, disabled, used_up), `admin_coupon_get(p_id) -> { coupon, usage, recent }`, `admin_coupon_save(p_id, p_expected_version, p_data) -> { id, version, created }` (p_id null creates), `admin_coupon_set_active(p_id, p_active, p_expected_version) -> { id, is_active, version, changed }`, `admin_coupon_delete(p_id) -> { id, deleted }`.
**Row fields:** id, code, description, type (percent|fixed), percent, amount_minor, min_order_minor, max_discount_minor, starts_at, ends_at, usage_limit, per_user_limit, first_order_only, excludes_discounted_items, is_active, version, state, used_count. Percent coupons keep basis points in the table (1000 = 10%); the functions show a plain percent. "Used" counts redemptions in status pending or redeemed.
**coupon-model.js:** `COUPON_STATE_LABELS`, `COUPON_FILTERS`, `COUPON_FILTER_LABELS`, `COUPON_SORT_FIELDS`, `COUPON_TYPE_LABELS`, `CODE_MAX`, `DESCRIPTION_MAX`, `couponState`, `couponStateLabel`, `cleanFilter`, `cleanSortField`, `parseRupees`, `istLocalToIso`, `isoToIstLocal`, `validateCoupon(form) -> { ok, errors, value }`, `couponSummary(value)`, `couponWarnings(value)`, `usageWords`, `canDelete`, `canChangeCode`, `formFromRow`. **coupons-csv.js:** `COUPON_CSV_COLUMNS`, `couponsCsv(rows)`.
**adminCouponService:** `list(query)`, `exportRows(query)`, `get(id)`, `save({ id?, expectedVersion?, form })` (VALIDATION_FAILED carries `details.errors`), `setActive({ id, active, expectedVersion? })`, `remove(id)`. Repository methods on `getRepos().auth`: `listAdminCoupons`, `exportAdminCoupons`, `getAdminCoupon`, `saveAdminCoupon`, `setAdminCouponActive`, `deleteAdminCoupon`.
**Components / page keys:** `createCouponForm({ initial?, codeLocked? }) -> { el, getForm(), setErrors(errors), focusFirst() }` (src/admin/components/coupon-form.js); `data-page="admin-coupons"`. List filter key: `status` (the `COUPON_FILTERS` words). Sortable columns: code, used_count, starts_at, ends_at.

## 8n. Phase 8-I contracts (reviews moderation; database RUN-tested by t15, pages written and NOT run in a browser)

- `adminReviewService.list({ search, filters.status, sortBy, sortDir, page, pageSize })` -> `{ total, counts, rows }`; sort `product_name` is sent to the database as `product`.
- `adminReviewService.exportRows(query)` -> rows (max 5000); `reviewsCsv(rows)` makes the CSV text.
- `adminReviewService.get(id)` -> `{ review, product }`.
- `adminReviewService.moderate({ id, to, reason?, from?, expectedVersion? })` -> `{ id, from_status, status, changed, version }`; throws `VALIDATION_FAILED` with `details.errors.reason` when a hide or reject has no good reason (5 to 500 characters).
- `adminReviewService.addNote({ id, note, expectedVersion? })` -> `{ id, version }`; state unchanged.
- `createReviewActions({ review, onChanged })` -> `{ el }`. Review states: pending, approved, hidden, rejected.
- ASSUMED by the pages (unchecked): `counts` keys pending / approved / hidden / rejected; `product.rating_count` and `product.rating_avg` (or `rating_average`); `createStatCard`, `createDataTable`, `createAdminDrawer` as used by coupons.js.

## 8o. Phase 8-J contracts (content; migration and t16 written, run NOT reported; pages written and NOT run in a browser)

- `adminContentService.list(kind, { search, filter, sort:{field,direction}, page, pageSize })` -> `{ total, counts, rows }`; kind = article | page | section | banner | announcement; filters all, draft, published, archived, scheduled, active, inactive; sort fields updated_at, title, status, publish_at, sort_order.
- `adminContentService.get(kind, id)` -> the item in full (with its version) or null.
- `saveArticle` / `savePage({ id?, form, expectedVersion? })` -> `{ id, kind, created, version, publishAt }`; `saveSection({ id?, form, existingConfig?, expectedVersion? })`; `saveBanner`; `saveBar`. Errors: `VALIDATION_FAILED` with `details.errors.<field>`.
- `setState({ kind, id, to, publishAt?, expectedVersion? })` -> `{ id, kind, from_status, status, changed, scheduled, version }`; states draft, published, archived; only an article can be scheduled.
- `setActive({ id, active, expectedVersion? })` (announcement bars); `reorder({ kind, ids })`; `remove({ kind, id, expectedVersion? })`.
- `uploadAdminContentImage(folder, file)` -> `{ path, url }` (folder articles | banners | sections | pages), reached as `getRepos().storage.uploadAdminContentImage`.
- Components: `createMarkdownEditor({ label, name, value, hint, required, onInput })`; `createArticleForm({ kind, initial })`, `createSectionForm({ kind: 'section'|'banner', initial, uploadImage })`, `createAnnouncementForm({ initial })`, each -> `{ el, getForm(), setErrors(errors), focusFirst() }`.
- ASSUMED by the pages (unchecked): list rows carry `version`, `status`, `type`, `config`, `placement`, `title`, `message`, `link_url`, `is_active`; the stored picture path is accepted for a section's `image_url` and a banner's `image_path`; `createFormField` accepts `maxlength` and `inputmode`; class `a-reviews__open` is now defined in content.css.

## 8p. Phase 8-K contracts (shipping; migration and t17 written, run NOT reported; pages written and NOT run in a browser)

- Permission: `shipping.manage`. Real columns: `shipping_zones` (name, states text[], is_default, is_active; version = updated_at in microseconds), `shipping_rates` (zone_id, method standard | express, name, charge_minor, free_above_minor, estimated_min_days, estimated_max_days, is_active; unique zone + method), `serviceable_pincodes` (pincode, zone_id, state, city, cod_available). The Cash on Delivery charge is the setting `cod_charge_minor` in `settings_public`.
- `adminShippingService.overview()` -> `{ zones, rates, cod, pincode_total }`; `listPincodes({ search, zoneId, cod, page, pageSize })` -> `{ total, rows }`.
- `saveZone({ id?, expectedVersion?, form })` / `saveRate(...)` -> `{ id, version, created }`; `setZoneActive` / `setRateActive({ id, active, expectedVersion? })`; `removeZone(id)` / `removeRate(id)` (a row in use is switched off, not deleted).
- `previewPincodes(text)` -> `{ rows, errors, duplicates, total }` (no network); `savePincodes({ zoneId, text, defaultState? })` -> `{ added, updated, skipped, duplicates }`; `changePincodes({ pincodes, action })`, action = remove | cod_on | cod_off | on | off, 1 to 1000 PINs; `saveCodCharge({ form, expectedVersion? })`.
- Form names: zone `{ name, states (text), is_default, is_active }`; rate `{ zone_id, method, label, charge, free_above, min_days, max_days, is_active }` (the service maps label -> name and days -> estimated_*_days). Errors: `VALIDATION_FAILED` with `details.errors.<field>`.
- Components: `createZoneForm({ initial })`, `createRateForm({ initial, zones, zoneId })`, each -> `{ el, getForm(), setErrors(errors), focusFirst() }`; `createPincodePanel({ zones, onChanged })` -> `{ el, reload(), setZones(zones) }`.
- ASSUMED by the pages (unchecked, I have not seen admin-shipping.js or the migration output): `overview()` zones carry `id, name, states, is_default, is_active, version`; rates carry `id, zone_id, method, name, charge_minor, free_above_minor, estimated_min_days, estimated_max_days, is_active, version`; `cod` is a number or `{ value, version }`; PIN rows carry `pincode, city, state, zone_id (or zone_name), cod_available`; `listPincodes` accepts `cod` as true / false / undefined; `createDataTable` filter value `all` means no filter and its `fetchPage` query has `search, filters, page, pageSize`; `createFormField` returns `setOptions` for selects (optional, used with `?.`).

## 8q. Phase 8-L contracts (payments; migration and t18 written, run NOT reported; page written and NOT run in a browser)
- Database functions (permission payments.view to read, payments.reconcile to change; errors start with VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, CONFLICT_VERSION): `admin_payments_list(p_query)`, `admin_payment_get(p_id)`, `admin_payments_summary(p_query)`, `admin_payment_reconcile(p_id, p_outcome, p_note, p_reference, p_expected_version)`, `admin_payment_add_note(p_id, p_note, p_reference)`. The version of a payment is `updated_at` in microseconds (no version column).
- Repository (on `getRepos().auth`): `listAdminPayments`, `exportAdminPayments`, `getAdminPayment`, `getAdminPaymentsSummary`, `reconcileAdminPayment`, `addAdminPaymentNote`.
- Service `adminPaymentService`: `list(query)` -> `{ total, counts, rows }` (query adds `from`, `to` as YYYY-MM-DD India days; filter in `filters.status`: all | attention | pending | paid | failed | refunded | cod); `exportRows(query)` (max 5000); `get(id)` -> `{ payment, order, attempts, events, refunds, history }`; `summary({ from, to })` -> `{ collected_minor, online_collected_minor, cod_collected_minor, refunded_minor, net_minor, pending_minor, failed_count, payment_count }`; `reconcile({ id, outcome: collected | not_collected, form: { note, reference }, expectedVersion })`; `addNote({ id, form: { note, reference } })`. Errors: `VALIDATION_FAILED` with `details.errors.<field>`.
- Component: `createPaymentActions({ payment, order, onChanged })` -> `{ el }`.
- ASSUMED, unchecked: the `refunds` columns used by the migration (payment_id, amount_minor, status processed / pending / processing / failed, reason, provider_refund_id, failure_reason, return_request_id, processed_at); `createDataTable` accepts the extra `from` / `to` keys only because the page adds them inside `fetchPage`, and `table.reload()` after a date change keeps the current page number; the payments table is not writable by the browser (t18 check 32); `audit_log` gets rows for `payments`.

## 8r. Phase 8-M contracts (analytics / reports; migration and t19 written, run NOT reported; page written and NOT run in a browser)
- Database function (permission analytics.view; errors start with FORBIDDEN or VALIDATION_FAILED): `admin_report_get(p_report text, p_query jsonb)` -> `{ report, from, to, grouping, include_demo, rows }`. `p_report` is one of revenue, orders, aov, products, categories, low_stock, acquisition, returning, coupons, cancellations, refunds, payment_failures. `p_query` = `{ from, to, grouping (day | week | month), include_demo }`; dates are YYYY-MM-DD India days (not needed for low_stock). Money is bigint paise (`_minor`); `period` is the period start date (week starts Monday).
- Row columns (match `REPORT_COLUMNS` in report-model.js): revenue `period, orders, revenue_minor, refunded_minor, net_minor`; orders `period, orders, online_orders, cod_orders`; aov `period, orders, revenue_minor, aov_minor`; products `product_name, units, revenue_minor`; categories `category_name, units, revenue_minor`; low_stock `product_name, variant, sku, available, low_stock_level`; acquisition `period, new_customers`; returning `period, customers, returning_customers, returning_percent`; coupons `code, uses, discount_minor`; cancellations `period, cancelled_orders, return_requests`; refunds `period, refund_count, refunded_minor`; payment_failures `period, failed_count, failed_minor`.
- Repository (on `getRepos().auth`): `getAdminReport({ report, from, to, grouping, includeDemo })` -> `{ report, from, to, grouping, include_demo, rows }`.
- Service `adminReportService`: `get({ report, from, to, grouping, includeDemo })` -> `{ report, from, to, grouping, includeDemo, rows }`. Errors: `VALIDATION_FAILED` with `details.errors = { field: message }` (unknown report, missing or reversed dates, more than 731 days, day grouping over 366 days).
- report-model.js exports: REPORT_KEYS, REPORT_LABELS, REPORTS_WITHOUT_DATES, COUNTED_ORDERS_RULE, REPORT_DEFINITIONS, REPORT_COLUMNS, GROUPINGS, GROUPING_LABELS, GROUPED_REPORTS, isReport, reportLabel, reportDefinition, reportColumns, usesDates, isGrouped, rangeDays, defaultGrouping, normalizeGrouping, periodLabel, averageOrderValue, percentOf, formatCell, displayRows, totalsRow, displayTotals, emptyReportMessage, rangeWords. reports-csv.js exports `reportCsv(report, rows, { from, to, grouping, includeDemo })`.
- Component: `createReportTable()` -> `{ el, update({ report, rows, grouping }), setMessage(text) }`.
- ASSUMED, unchecked: `createFormField({ as: 'select', onInput })` calls onInput with the chosen value and has `setValue` and `el`; `h()` skips null children and sets `type`, `id`, `for`, `scope` as attributes; `downloadTextFile(name, text, type)`; the build picks up `admin/analytics.html` without a vite.config.js change; `ADMIN_PAGES` may have no `analytics` label (the sidebar falls back to "Analytics"); the report-model test file may check the old label text "Paid online" or a categories totals row (both changed).

## 8s. Phase 8-N contracts (store settings; migration and t20 written, run NOT reported; page written and NOT run in a browser)
- Database (permission `settings.manage`, second factor checked by `has_permission`): `admin_settings_list() -> { items: [{ key, scope: 'public'|'private', value, version }] }` (only allow-listed keys that exist); `admin_settings_save(p_changes jsonb) -> { saved: [{ key, scope, version, deleted, changed }] }` where p_changes = `[{ key, value (JSON null removes), expected_version (null when the setting does not exist yet) }]`, at most 30, no key twice, all-or-nothing. Errors: VALIDATION_FAILED, FORBIDDEN, CONFLICT_VERSION.
- Allow-list (22): public `store_name`(required), `store_tagline`, `logo_url`, `seller_support_email`, `seller_support_phone`, `business_hours`, `social_links` (list of { label, url }, https, max 8), `seller_legal_name`, `seller_address`, `seller_gstin`, `seller_state` (official state name), `seller_grievance_contact`, `return_window_days` (0-365), `new_arrivals_days` (1-365), `product_shipping_info_md`, `product_returns_info_md`, `seo_default_title`, `seo_default_description`, `seo_share_image_url`; private `cod_needs_staff_confirmation` (bool), `cod_confirmation_hours` (1-720), `stock_reservation_minutes` (1-1440). `cod_charge_minor` is NOT in the list (admin_cod_charge_save, Shipping).
- Repository methods on `auth`: `getAdminSettings() -> { items }`, `saveAdminSettings(changes) -> { saved }`.
- Service: `adminSettingsService.load() -> { stored }` (stored = { key: { value, version, scope } }); `adminSettingsService.saveSection({ sectionId, form, stored }) -> { saved, changed, nothingToSave }`; failures throw VALIDATION_FAILED with `details.errors = { key: message }`.
- settings-model.js exports: SETTING_TYPES, SETTINGS_SECTIONS, READ_ONLY_FACTS, ALL_KEYS, getField, isKnownKey, getSection, rupeesTextToPaise, paiseToRupeesText, parseLinksText, linksToText, validateField, toFormValue, displayValue, buildSectionChanges. integration-guide.js exports: INTEGRATIONS, getIntegration, looksLikeSecretValue.
- Component: `createSettingsForm({ section, stored })` -> `{ el, getForm(), setErrors(errors), focusFirst() }`.
- ASSUMED, unchecked: `createFormField` accepts `as: 'textarea'`, `rows`, `maxlength`, `inputmode`; `h()` skips null children and accepts a `details` / `summary` element; `mountAdminLayout` returns `{ content }`; the build picks up `admin/settings.html` without a vite.config.js change; the audit triggers cover both settings tables; the `version` column rises on every update; no setting is read by code yet for `seo_*` keys and `logo_url` (the storefront and Phase 9 will read them).

## 9. Phase 9 contracts (SEO, launch checks, end-to-end tests; written, NOT run)

- Database (anon may run, read only, published rows only): `seo_page_data(kind, slug)` -> one JSON row of public fields for `kind` product | category | collection | article | page (or nothing); `seo_sitemap_urls()` -> list of public URLs with last-changed dates. Migration `20261111001600`. Exact JSON field names: see the header of `src/core/seo-tags.js` and `supabase/tests/db/t21_seo_reads.sql` (not re-listed here, to avoid a second copy that can drift).
- `src/core/seo-tags.js`: pure functions that build title, description, canonical, Open Graph, JSON-LD (Product, BreadcrumbList, Article, Organization) and the safe head HTML. No browser or Node APIs.
- Edge Functions (Netlify): `netlify/edge-functions/seo-inject.js` (HTML pages for products, categories, collections, articles, pages), `sitemap.js` (`/sitemap.xml`). Variables: `SITE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`.
- npm scripts: `check:launch` (`scripts/check-launch.mjs`, run after build; exit code 1 while launch blockers remain), `check:headers` (`scripts/audit-headers.mjs`, reads `dist/_headers`), `test:e2e` (Playwright).
- Rate limit bucket answer (unchanged, now tested by t22): `edge_rate_limit(p_bucket, p_key_hash, p_max, p_window_seconds)` -> `{ allowed, hits, limit, retry_after_seconds }`; bucket `^[a-z0-9_.:-]{1,60}$`, key a hex hash of 16 to 128 characters, max 1 to 100000, window 1 to 86400 seconds; service_role only.
- End-to-end test variables: `E2E_ALLOW_ORDERS=yes` (required to place orders), `E2E_BASE_URL`, `E2E_PRODUCT_SLUG`, `E2E_PIN` (default 110001), `E2E_CUSTOMER_EMAIL`, `E2E_CUSTOMER_PASSWORD`, `E2E_DELIVERED_ORDER_ID`. Locators use class names seen in the code (`.c-cart__lines`, `.c-return-flow`, `.c-account__order-card`, `.c-account__badge`) and visible words for components not seen (ASSUMED).
