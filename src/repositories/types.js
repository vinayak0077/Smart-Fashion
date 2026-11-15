/**
 * Repository interfaces (CONTRACTS.md section 5).
 *
 * A repository is a promise about WHAT can be asked of the backend, not HOW.
 * Every adapter (Supabase, in-memory, a future one) must provide every method listed here.
 * Every method is async and throws AppError (never a raw error, never {error}).
 *
 * The data shapes are the "Data shapes" of CONTRACTS.md section 2. Money is integer paise.
 * Nothing in this file imports a backend library.
 */

/** @typedef {number} Money  integer paise */
/** @typedef {string} ISODate */
/** @typedef {{ signal?: AbortSignal }} CallOptions */

/** @typedef {{ userId: string, email: string, emailConfirmed: boolean, roles: string[], aal: 'aal1'|'aal2' }} Session */
/** @typedef {{ id: string, full_name: string, phone: string|null, avatar_url: string|null, marketing_opt_in: boolean }} Profile */
/** @typedef {{ variant_id: string, quantity: number }} CartLine */

/**
 * @typedef {Object} QuoteLine
 * @property {string} variant_id
 * @property {string} product_name
 * @property {string} color
 * @property {string} size
 * @property {Money} unit_price_minor
 * @property {Money|null} compare_at_minor
 * @property {number} quantity
 * @property {Money} line_subtotal_minor
 * @property {Money} line_discount_minor
 * @property {Money} tax_minor
 * @property {Array<'out_of_stock'|'insufficient_stock'|'unavailable'|'price_changed'>} issues
 * @property {number} [available_quantity]
 */

/**
 * @typedef {Object} Quote   exactly what the SQL function quote_cart returns (CONTRACTS 6c)
 * @property {QuoteLine[]} lines
 * @property {{ code: string, valid: boolean, error_code?: string, discount_minor: Money }|null} coupon
 * @property {{ method: string, charge_minor: Money, estimated_min_days: number, estimated_max_days: number, serviceable: boolean, reason?: string|null, cod_available?: boolean }} shipping
 * @property {Money} cod_charge_minor
 * @property {{ total_minor: Money, breakup: unknown[] }} tax
 * @property {Money} subtotal_minor
 * @property {Money} discount_total_minor
 * @property {Money} total_minor
 * @property {'INR'} currency
 * @property {string[]} [setup_issues]
 */

/**
 * Repository method lists. Used by the registry to check an adapter is complete and by the
 * contract tests. Keep in step with CONTRACTS.md section 5.
 */
export const REPOSITORY_METHODS = Object.freeze({
  auth: [
    'signUp',
    'signInWithPassword',
    'signInWithOAuth',
    'signOut',
    'getSession',
    'refresh',
    'requestPasswordReset',
    'updatePassword',
    'onAuthStateChange',
    'listMfaFactors',
    'hasPermission',
  ],
  profile: ['get', 'update', 'uploadAvatar', 'requestDeletion'],
  catalog: [
    'getProductBySlug',
    'listProducts',
    'search',
    'getRelated',
    'getAvailability',
    'listCategories',
    'getCategoryBySlug',
    'listCollections',
    'getCollectionBySlug',
  ],
  cart: ['load', 'replace', 'merge'],
  wishlist: ['list', 'add', 'remove', 'clear'],
  address: ['list', 'create', 'update', 'remove', 'setDefault'],
  pricing: ['quoteCart'],
  order: [
    'createOrder',
    'startPayment',
    'listMine',
    'getMine',
    'cancel',
    'track',
    'lookupGuest',
    'getForConfirmation',
  ],
  payment: ['openCheckout', 'verifyPayment'],
  returns: ['getEligibility', 'submit', 'listMine'],
  review: ['listForProduct', 'canReview', 'submit', 'edit'],
  support: ['submit', 'listMine', 'getThread', 'reply'],
  content: [
    'getHomepageSections',
    'getArticles',
    'getArticleBySlug',
    'getNavigation',
    'getPage',
    'getAnnouncements',
    'getPublicSettings',
  ],
  storage: ['upload', 'getPublicUrl', 'getSignedUrl', 'remove'],
});

/**
 * Method notes that are not obvious from the name.
 *
 * auth.hasPermission(key)        -> boolean. Asks the database (has_permission), never the browser.
 * cart.load()                    -> CartLine[] of the signed-in customer.
 * cart.replace(lines)            -> saves the whole list (signed-in only). Guests never call it.
 * cart.merge(guestLines)         -> CartLine[]. Sums quantities, no duplicates. Caps are applied by cartService.
 * pricing.quoteCart(args)        -> Quote. args = { items, couponCode?, pincode?, shippingMethod?, paymentMethod? }
 * order.createOrder(input)       -> { orderId, orderNumber, accessToken?, expiresAt? }  (Edge Function create-order)
 * order.startPayment(orderId)    -> { razorpayOrderId, keyId, amount_minor, currency }
 * payment.openCheckout(opts)     -> resolves with the browser result, or rejects (cancelled / failed). NEVER proof of payment.
 * payment.verifyPayment(...)     -> { status: 'paid'|'pending'|'failed' } as reported by the SERVER.
 * storage.upload(bucket, path, file, opts) -> { path }
 */
export const REPOSITORY_NOTES = 'See the JSDoc above; method signatures are in CONTRACTS.md section 5.';

// END OF FILE
