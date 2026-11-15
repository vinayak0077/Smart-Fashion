// src/pages/lib/cart-view-state.js
// Pure helpers for the cart page. They only READ a quote_cart result (CONTRACTS 6c);
// they never calculate a price or a total (PART 3.4).

export const MAX_LINE_QUANTITY = 100;

/** Friendly text for each coupon error code (CONTRACTS 6c). */
export const COUPON_MESSAGES = Object.freeze({
  COUPON_INVALID: 'That code is not valid. Check it and try again.',
  COUPON_EXPIRED: 'That code has expired.',
  COUPON_NOT_STARTED: 'That code is not active yet.',
  COUPON_MIN_ORDER: 'Your order is below the minimum amount for this code.',
  COUPON_NOT_ELIGIBLE: 'This code does not apply to the items in your cart.',
  COUPON_LIMIT_REACHED: 'This code has reached its usage limit.',
  COUPON_ALREADY_USED: 'You have already used this code.',
  RATE_LIMITED: 'Too many code checks. Please wait a few minutes and try again.',
});

const COUPON_FALLBACK = 'This code could not be applied.';

/**
 * @param {string|undefined|null} code
 * @returns {string}
 */
export function couponMessage(code) {
  if (typeof code === 'string' && Object.hasOwn(COUPON_MESSAGES, code)) return COUPON_MESSAGES[code];
  return COUPON_FALLBACK;
}

/**
 * Describes the coupon part of a quote.
 * @param {object|null|undefined} quote
 * @returns {{ state: 'none'|'applied'|'rejected', code?: string, discountMinor?: number, message?: string }}
 */
export function couponStatus(quote) {
  const coupon = quote && quote.coupon;
  if (!coupon || typeof coupon !== 'object') return { state: 'none' };
  if (coupon.valid === true) {
    return { state: 'applied', code: coupon.code, discountMinor: coupon.discount_minor || 0 };
  }
  return { state: 'rejected', code: coupon.code, message: couponMessage(coupon.error_code) };
}

function issueCodes(line) {
  const raw = line && Array.isArray(line.issues) ? line.issues : [];
  return raw
    .map((i) => (typeof i === 'string' ? i : i && (i.code || i.type)))
    .filter((i) => typeof i === 'string');
}

/**
 * The most important problem with one line, or null.
 * @param {object} line  a quote line
 * @returns {null | { code: string, severity: 'error', blocking: true, message: string, maxQuantity: number }}
 */
export function lineNotice(line) {
  const codes = issueCodes(line);
  if (codes.length === 0) return null;
  const available = Number.isInteger(line.available_quantity) ? Math.max(0, line.available_quantity) : null;

  if (codes.includes('unavailable')) {
    return {
      code: 'unavailable',
      severity: 'error',
      blocking: true,
      message: 'This item is no longer available. Remove it to continue.',
      maxQuantity: 0,
    };
  }
  if (codes.includes('out_of_stock') || (codes.includes('insufficient_stock') && available === 0)) {
    return {
      code: 'out_of_stock',
      severity: 'error',
      blocking: true,
      message: 'This item is out of stock. Remove it to continue.',
      maxQuantity: 0,
    };
  }
  if (codes.includes('insufficient_stock')) {
    return {
      code: 'insufficient_stock',
      severity: 'error',
      blocking: true,
      message:
        available === null
          ? 'Not enough stock for this quantity. Lower the quantity to continue.'
          : `Only ${available} available. Lower the quantity to continue.`,
      maxQuantity: available === null ? 1 : available,
    };
  }
  // Any other code is still blocking: checkout must refuse ANY line with issues.
  return {
    code: codes[0],
    severity: 'error',
    blocking: true,
    message: 'There is a problem with this item. Update or remove it to continue.',
    maxQuantity: MAX_LINE_QUANTITY,
  };
}

/**
 * Largest quantity the stepper may offer for a line.
 * @param {object} line
 * @returns {number}
 */
export function maxQuantityForLine(line) {
  if (line && Number.isInteger(line.available_quantity)) {
    return Math.max(1, Math.min(MAX_LINE_QUANTITY, line.available_quantity));
  }
  return MAX_LINE_QUANTITY;
}

/**
 * Can the customer go to checkout from the cart?
 * @param {object|null|undefined} quote
 * @returns {{ blocked: boolean, reasons: string[] }}
 */
export function checkoutBlockers(quote) {
  const reasons = [];
  if (!quote || !Array.isArray(quote.lines) || quote.lines.length === 0) {
    return { blocked: true, reasons: ['empty_cart'] };
  }
  if (quote.lines.some((l) => lineNotice(l) !== null)) reasons.push('line_issues');
  if (Array.isArray(quote.setup_issues) && quote.setup_issues.length > 0) reasons.push('setup_issues');
  return { blocked: reasons.length > 0, reasons };
}

/**
 * Text for the blocked checkout button area.
 * @param {string[]} reasons
 * @returns {string}
 */
export function blockerMessage(reasons) {
  if (!Array.isArray(reasons) || reasons.length === 0) return '';
  if (reasons.includes('setup_issues')) return 'Checkout is not available right now. Please try again later.';
  if (reasons.includes('line_issues')) return 'Fix the items marked above to continue to checkout.';
  return '';
}

/**
 * Shipping row for the summary. Before a PIN code is known it says "calculated at checkout".
 * @param {object|null|undefined} quote
 * @param {string} [pincode]  the PIN the customer typed in the cart, if any
 * @returns {{ kind: 'pending'|'free'|'charge'|'unserviceable', amountMinor?: number, message?: string, minDays?: number, maxDays?: number }}
 */
export function shippingRow(quote, pincode) {
  const shipping = quote && quote.shipping;
  const hasPin = typeof pincode === 'string' && /^\d{6}$/.test(pincode.trim());
  if (!hasPin || !shipping) return { kind: 'pending' };
  if (shipping.serviceable === true) {
    const amount = Number.isInteger(shipping.charge_minor) ? shipping.charge_minor : 0;
    return {
      kind: amount === 0 ? 'free' : 'charge',
      amountMinor: amount,
      minDays: shipping.estimated_min_days,
      maxDays: shipping.estimated_max_days,
    };
  }
  const messages = {
    pincode_required: 'Enter a PIN code to see delivery.',
    invalid_pincode: 'That PIN code is not valid.',
    not_serviceable: 'We do not deliver to this PIN code yet.',
    not_configured: 'Delivery is not set up yet. Please try again later.',
  };
  const reason = shipping.reason;
  return {
    kind: reason === 'pincode_required' ? 'pending' : 'unserviceable',
    message: Object.hasOwn(messages, reason) ? messages[reason] : 'Delivery is not available for this PIN code.',
  };
}

/**
 * Tax row. Tax is already inside the prices; the amount is only shown once a PIN is known.
 * @param {object|null|undefined} quote
 * @param {string} [pincode]
 * @returns {{ kind: 'pending'|'included', amountMinor?: number }}
 */
export function taxRow(quote, pincode) {
  const hasPin = typeof pincode === 'string' && /^\d{6}$/.test(pincode.trim());
  const total = quote && quote.tax && quote.tax.total_minor;
  if (!hasPin || !Number.isInteger(total)) return { kind: 'pending' };
  return { kind: 'included', amountMinor: total };
}

/**
 * Sentence for a price change reported by cartService.quote() in `price_changes`
 * ({ variant_id, from_minor, to_minor }). The caller passes its own money formatter.
 * @param {{ from_minor: number, to_minor: number }} change
 * @param {(minor: number) => string} format
 * @returns {string}
 */
export function priceChangeMessage(change, format) {
  const word = change.to_minor > change.from_minor ? 'went up' : 'went down';
  return `The price ${word} from ${format(change.from_minor)} to ${format(change.to_minor)}.`;
}

/**
 * Turns quote.price_changes into a lookup by variant id.
 * @param {object|null|undefined} quote
 * @returns {Map<string, { from_minor: number, to_minor: number }>}
 */
export function priceChangesByVariant(quote) {
  const map = new Map();
  for (const c of quote && Array.isArray(quote.price_changes) ? quote.price_changes : []) {
    if (c && typeof c.variant_id === 'string' && Number.isInteger(c.from_minor) && Number.isInteger(c.to_minor)) {
      map.set(c.variant_id, { from_minor: c.from_minor, to_minor: c.to_minor });
    }
  }
  return map;
}

// END OF FILE
