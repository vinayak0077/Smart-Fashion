/**
 * checkout-state.js (PLAN_P5 001): pure helpers for the checkout page. No DOM, no network, no money maths.
 * Every number on the checkout page comes from quote_cart (cartService.quote or buyNowService.quote); nothing here adds up a price.
 * The server validates everything again.
 */
import { isBlank, isEmail, isIndianPhone, isPin, normalizeIndianPhone } from '../../core/validate.js';

export const BUY_NOW_PARAM = 'buy_now';
export const MAX_BUY_NOW_QUANTITY = 100;

/** Indian states and union territories for the address form (the person picks one; the server checks the PIN). */
export const INDIAN_STATES = Object.freeze([
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
]);

const VARIANT_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Reads the Buy Now address parameter: "<variantId>:<quantity>" (PART 4 Phase 5, D-Buy-Now).
 * @param {unknown} value
 * @returns {{ variant_id: string, quantity: number } | null} null when it is missing or malformed (the page then uses the cart)
 */
export function parseBuyNow(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split(':');
  if (parts.length !== 2) return null;
  const [variantId, rawQty] = parts;
  if (!VARIANT_ID.test(variantId)) return null;
  if (!/^[0-9]{1,3}$/.test(rawQty)) return null;
  const quantity = Number(rawQty);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_BUY_NOW_QUANTITY) return null;
  return { variant_id: variantId, quantity };
}

/** The reverse of parseBuyNow: the value to put after "?buy_now=". */
export function buildBuyNowValue(variantId, quantity) {
  const line = parseBuyNow(`${variantId}:${quantity}`);
  return line ? `${line.variant_id}:${line.quantity}` : null;
}

/**
 * Contact details. Signed-in customers use their account email; guests must give email and phone (PART 5.8 additions).
 * @returns {{ valid: boolean, errors: Record<string,string> }}
 */
export function validateContact({ email, signedIn = false } = {}) {
  const errors = {};
  if (!signedIn) {
    if (isBlank(email)) errors.email = 'Enter your email address.';
    else if (!isEmail(String(email).trim())) errors.email = 'Enter a valid email address.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

/**
 * Delivery address fields (same rules as addressService, so the message is the same before and after saving).
 * @param {Record<string, unknown>} address
 * @returns {{ valid: boolean, errors: Record<string,string> }}
 */
export function validateAddress(address = {}) {
  const errors = {};
  if (isBlank(address.full_name)) errors.full_name = 'Enter the full name.';
  if (!isIndianPhone(address.phone)) errors.phone = 'Enter a valid 10-digit mobile number.';
  if (isBlank(address.line1)) errors.line1 = 'Enter the address line.';
  if (isBlank(address.city)) errors.city = 'Enter the city.';
  if (isBlank(address.state)) errors.state = 'Choose the state.';
  if (!isPin(String(address.pincode ?? '').trim())) errors.pincode = 'Enter a valid 6-digit PIN code.';
  return { valid: Object.keys(errors).length === 0, errors };
}

/** A clean copy of the address (trimmed text, phone as 10 digits, empty optional fields removed). */
export function cleanAddress(address = {}) {
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  const out = {
    full_name: text(address.full_name),
    phone: normalizeIndianPhone(address.phone) ?? text(address.phone),
    line1: text(address.line1),
    city: text(address.city),
    state: text(address.state),
    pincode: text(address.pincode),
  };
  for (const key of ['line2', 'landmark']) {
    const v = text(address[key]);
    if (v) out[key] = v;
  }
  return out;
}

/**
 * Which payment choices to offer for this quote (D08). Online is always offered; Cash on Delivery only when the server says
 * it is available for this PIN and order. Nothing here decides a charge: the COD charge shown is `quote.cod_charge_minor`.
 * @param {object|null} quote a quote asked for with this PIN
 * @param {{ pincodeKnown: boolean }} [state]
 * @returns {Array<{ id: 'online'|'cod', available: boolean, note: string }>}
 */
export function paymentOptions(quote, { pincodeKnown = false } = {}) {
  const online = { id: 'online', available: true, note: 'Pay securely with UPI, card or net banking.' };
  let cod;
  if (!pincodeKnown) cod = { id: 'cod', available: false, note: 'Enter your PIN code to see if Cash on Delivery is available.' };
  else if (quote?.shipping?.cod_available === true) cod = { id: 'cod', available: true, note: 'Pay when your order arrives.' };
  else if (quote?.shipping?.reason === 'cod_not_available' || quote?.shipping?.cod_available === false) {
    cod = { id: 'cod', available: false, note: 'Cash on Delivery is not available for this order.' };
  } else cod = { id: 'cod', available: false, note: 'Cash on Delivery is not available right now.' };
  return [online, cod];
}

const BLOCKER_TEXT = Object.freeze({
  empty: 'Your cart is empty.',
  setup: 'Checkout is not ready yet. Please try again later.',
  line_issues: 'Some items need your attention before you can order.',
  contact: 'Enter your email address.',
  address: 'Complete your delivery address.',
  not_serviceable: 'We cannot deliver to this PIN code with this choice.',
  coupon: 'Remove the coupon that cannot be used, or fix it.',
  payment: 'Choose how you want to pay.',
  cod_confirm: 'Please confirm the Cash on Delivery order.',
  terms: 'Please accept the terms and policies.',
  expired: 'Your reserved time ran out. Please start again.',
  busy: 'Placing your order...',
});

/**
 * Reasons "Place order" must stay disabled (PART 5.8 additions). An empty list means the button may be enabled.
 * @param {{ quote: object|null, contactValid: boolean, addressValid: boolean, paymentMethod: ''|'online'|'cod', codConfirmed: boolean,
 *           termsAccepted: boolean, busy?: boolean, expired?: boolean }} input
 * @returns {string[]} codes (keys of BLOCKER_TEXT), in the order to show them
 */
export function placeOrderBlockers({ quote, contactValid, addressValid, paymentMethod, codConfirmed, termsAccepted, busy = false, expired = false }) {
  const out = [];
  if (busy) out.push('busy');
  if (expired) out.push('expired');
  if (!quote || !quote.lines?.length) {
    out.push('empty');
    return out;
  }
  if (quote.setup_issues?.length) out.push('setup');
  if (quote.lines.some((l) => l.issues?.length)) out.push('line_issues');
  if (!contactValid) out.push('contact');
  if (!addressValid) out.push('address');
  else if (!quote.shipping?.serviceable) out.push('not_serviceable');
  if (quote.coupon && quote.coupon.valid === false) out.push('coupon');
  if (paymentMethod !== 'online' && paymentMethod !== 'cod') out.push('payment');
  else if (paymentMethod === 'cod' && !codConfirmed) out.push('cod_confirm');
  if (!termsAccepted) out.push('terms');
  return out;
}

/** Friendly sentence for one blocker code. */
export function blockerText(code) {
  return BLOCKER_TEXT[code] ?? 'Please check the form.';
}

/**
 * Turns a thrown order error into a message and a next step for the page.
 * @param {{ code?: string, message?: string, details?: any }} error an AppError
 * @returns {{ message: string, action: 'fix_form'|'review_cart'|'retry'|'restart'|'sign_in', variantId?: string }}
 */
export function checkoutErrorAdvice(error) {
  const code = error?.code;
  if (code === 'OUT_OF_STOCK' || code === 'NOT_FOUND') {
    return { message: error.message || 'Some items are no longer available in that quantity.', action: 'review_cart', variantId: error.details?.variant_id };
  }
  if (code === 'PRICE_CHANGED') return { message: 'A price changed while you were checking out. Please review your order.', action: 'review_cart' };
  if (code === 'VALIDATION_FAILED') return { message: error.message || 'Please check the form.', action: 'fix_form' };
  if (code === 'RESERVATION_EXPIRED') return { message: 'Your reserved time ran out. Please start again.', action: 'restart' };
  if (code === 'AUTH_REQUIRED') return { message: 'Please sign in again to continue.', action: 'sign_in' };
  if (typeof code === 'string' && code.startsWith('COUPON_')) return { message: error.message || 'That coupon cannot be used.', action: 'fix_form' };
  return { message: error?.message || 'Something went wrong. Please try again.', action: 'retry' };
}

// END OF FILE
