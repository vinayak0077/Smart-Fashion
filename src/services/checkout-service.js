/**
 * checkoutService (CONTRACTS section 4, PART 3.4).
 *
 * The browser sends: which variants and how many, the address, the shipping and payment choice, the coupon code,
 * and the total it SAW (so the server can refuse if it changed). It never sends a price.
 * What the Razorpay window returns is NOT proof of payment: confirmPayment() asks the server.
 * The cart is emptied only when the server says the order is paid (online) or the order exists (cash on delivery).
 */
import { AppError } from '../core/errors.js';
import { isEmail } from '../core/validate.js';
import { getRepos } from '../repositories/registry.js';
import { addressService } from './address-service.js';
import { authService } from './auth-service.js';
import { cartService } from './cart-service.js';

const SETUP_MESSAGE = 'Checkout is not ready yet. Please try again later.';

/** A new key for one checkout attempt. Keep the same key when the person retries the SAME attempt. */
export function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  throw new AppError('CONFIG_MISSING', 'This browser cannot start a secure checkout.');
}

/** Throws when the server's quote says this cart cannot be ordered. */
function assertOrderable(quote) {
  if (quote.setup_issues?.length) throw new AppError('CONFIG_MISSING', SETUP_MESSAGE, { setup_issues: quote.setup_issues });
  if (!quote.lines?.length) throw new AppError('VALIDATION_FAILED', 'Your cart is empty.');
  const bad = quote.lines.find((l) => l.issues?.length);
  if (bad) {
    const code = bad.issues.includes('unavailable') ? 'NOT_FOUND' : 'OUT_OF_STOCK';
    throw new AppError(code, 'Some items in your cart are not available in the quantity you chose.', { variant_id: bad.variant_id, issues: bad.issues });
  }
  if (!quote.shipping?.serviceable) {
    throw new AppError('VALIDATION_FAILED', 'We cannot deliver to that PIN code with this shipping or payment choice.', { reason: quote.shipping?.reason ?? null });
  }
  if (quote.coupon && !quote.coupon.valid) {
    throw new AppError(quote.coupon.error_code || 'COUPON_INVALID', 'That coupon cannot be used.');
  }
}

async function resolveAddress(address) {
  if (address && typeof address === 'object') return address;
  if (typeof address === 'string' && address) {
    const found = (await addressService.list()).find((a) => a.id === address);
    if (found) return found;
  }
  throw new AppError('VALIDATION_FAILED', 'Choose a delivery address.', { field: 'address' });
}

function toServerAddress(a) {
  return {
    full_name: a.full_name,
    phone: a.phone,
    line1: a.line1,
    line2: a.line2 ?? undefined,
    landmark: a.landmark ?? undefined,
    city: a.city,
    state: a.state,
    pincode: a.pincode,
  };
}

export const checkoutService = {
  /** Fresh server quote for the current cart. @returns {Promise<{ quote: import('../repositories/types.js').Quote }>} */
  async startCheckout(opts = {}) {
    if (cartService.count() === 0) throw new AppError('VALIDATION_FAILED', 'Your cart is empty.');
    const quote = await cartService.quote(opts);
    return { quote };
  },

  /**
   * @param {string} idempotencyKey one per checkout attempt (see newIdempotencyKey)
   * @param {{ address: object|string, shippingMethod?: string, paymentMethod: 'online'|'cod', couponCode?: string,
   *           captchaToken?: string, guestEmail?: string }} input
   */
  async createOrder(idempotencyKey, input = {}, opts = {}) {
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 16) {
      throw new AppError('VALIDATION_FAILED', 'Start the checkout again.');
    }
    if (input.paymentMethod !== 'online' && input.paymentMethod !== 'cod') {
      throw new AppError('VALIDATION_FAILED', 'Choose how you want to pay.', { field: 'paymentMethod' });
    }
    const address = await resolveAddress(input.address);
    const session = authService.getSession();
    const email = session?.email || String(input.guestEmail ?? '').trim();
    if (!isEmail(email)) throw new AppError('VALIDATION_FAILED', 'Enter a valid email address.', { field: 'guestEmail' });

    const shippingMethod = input.shippingMethod || 'standard';
    const quote = await cartService.quote({
      couponCode: input.couponCode,
      pincode: address.pincode,
      shippingMethod,
      paymentMethod: input.paymentMethod,
      signal: opts.signal,
    });
    assertOrderable(quote);

    const created = await getRepos().order.createOrder(
      {
        idempotencyKey,
        items: cartService.getLines(),
        customer: { name: address.full_name, email, phone: address.phone },
        shippingAddress: toServerAddress(address),
        couponCode: input.couponCode || null,
        shippingMethod,
        paymentMethod: input.paymentMethod,
        expectedTotalMinor: quote.total_minor,
        captchaToken: input.captchaToken,
      },
      { signal: opts.signal },
    );
    if (input.paymentMethod === 'cod') {
      try {
        await cartService.clear();
      } catch {
        // The order exists; a cart that could not be emptied is not a failed order.
      }
    }
    return created;
  },

  /**
   * Asks the server to open a Razorpay order for an existing order.
   * @param {string} orderId
   * @param {string} [accessToken] guests only
   * @returns {Promise<{ razorpayOrderId: string, keyId: string, amount_minor: number, currency: 'INR' }>}
   */
  async startPayment(orderId, accessToken, opts = {}) {
    if (typeof orderId !== 'string' || !orderId) throw new AppError('NOT_FOUND');
    return getRepos().order.startPayment(orderId, accessToken, opts);
  },

  /**
   * Opens Razorpay's window for `payment` (from createOrder or startPayment) and returns what it reported.
   * This is NOT proof of payment: pass it to confirmPayment.
   */
  async openPaymentWindow(payment, prefill = {}) {
    if (!payment?.razorpayOrderId || !payment?.keyId) throw new AppError('CONFIG_MISSING', 'Online payment is not set up yet.');
    return getRepos().payment.openCheckout({
      keyId: payment.keyId,
      razorpayOrderId: payment.razorpayOrderId,
      amount_minor: payment.amount_minor,
      currency: payment.currency || 'INR',
      prefill,
    });
  },

  /**
   * The server verifies the payment. Never trusts the browser.
   * @returns {Promise<{ confirmed: boolean, status: 'paid'|'pending'|'failed' }>}
   */
  async confirmPayment(orderId, paymentResult, accessToken) {
    if (typeof orderId !== 'string' || !orderId) throw new AppError('NOT_FOUND');
    const answer = await getRepos().payment.verifyPayment(orderId, paymentResult, accessToken);
    const confirmed = answer?.status === 'paid';
    if (confirmed) {
      try {
        await cartService.clear();
      } catch {
        // Paid is paid; a cart that could not be emptied is not a failed payment.
      }
    }
    return { confirmed, status: answer?.status ?? 'pending' };
  },

  /** @returns {Promise<import('../repositories/types.js').Order>} */
  async getOrderForConfirmation(orderNumber, accessToken, opts = {}) {
    return getRepos().order.getForConfirmation(orderNumber, accessToken, opts);
  },
};

// END OF FILE
