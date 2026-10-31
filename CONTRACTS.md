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
create_order_tx(...)     called by Edge Function create-order; re-runs quote_cart inside the transaction, locks inventory, reserves stock,
                         snapshots items and address, one order per idempotency_key.
Edge Functions:  create-order, verify-payment, razorpay-webhook   (webhooks stored in payment_events with UNIQUE provider_event_id)
```

---

## 7. Page entry contract (Phase 2 onward)

Every real page has one entry module in `src/pages/` that calls `initPage({ protect?, permission? })` (`src/core/bootstrap.js`, Phase 2):
check config (Setup required screen if missing) -> render navbar as "pending" -> `authService.restore()` -> redirect to `/login?next=` if protected -> hydrate cart and wishlist -> render navbar/footer.
Protected pages also add a `pageshow` handler so the Back button after logout never shows a cached private page.
