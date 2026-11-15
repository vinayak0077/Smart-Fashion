/**
 * buyNowService (PLAN_P5 024, added): checkout for ONE line chosen with "Buy now", without touching the cart.
 * checkoutService and cartService only work from the cart, so this mirrors checkoutService.createOrder for an explicit line.
 * Same rules: the browser sends which variant and how many, the address, the shipping and payment choice, the coupon code and
 * the total it SAW. It never sends a price. The server (quote_cart inside create_order_tx) decides every number.
 * The cart is never changed: a Buy Now order does not clear it.
 *
 * ASSUMPTION (unchecked, I have not seen src/repositories/registry.js): the registry has the repositories under the names
 * `pricing` (quoteCart), `order` and `address`, as the other services use them. See DECISIONS_LOG P5-02.
 */
import { AppError } from '../core/errors.js';
import { isEmail } from '../core/validate.js';
import { getRepos } from '../repositories/registry.js';
import { addressService } from './address-service.js';
import { authService } from './auth-service.js';

const SETUP_MESSAGE = 'Checkout is not ready yet. Please try again later.';
const MAX_QUANTITY = 100;

/** @returns {{ variant_id: string, quantity: number }} a clean copy, or throws */
function cleanLine(line) {
  const variantId = typeof line?.variant_id === 'string' ? line.variant_id : '';
  const quantity = Number(line?.quantity);
  if (!variantId || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw new AppError('VALIDATION_FAILED', 'That item could not be added to checkout.');
  }
  return { variant_id: variantId, quantity };
}

/** Throws when the server's quote says this order cannot be placed (same checks as checkoutService). */
function assertOrderable(quote) {
  if (quote.setup_issues?.length) throw new AppError('CONFIG_MISSING', SETUP_MESSAGE, { setup_issues: quote.setup_issues });
  if (!quote.lines?.length) throw new AppError('VALIDATION_FAILED', 'That item could not be found.');
  const bad = quote.lines.find((l) => l.issues?.length);
  if (bad) {
    const code = bad.issues.includes('unavailable') ? 'NOT_FOUND' : 'OUT_OF_STOCK';
    throw new AppError(code, 'This item is not available in the quantity you chose.', { variant_id: bad.variant_id, issues: bad.issues });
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

export const buyNowService = {
  /**
   * Server quote for one line. Every number comes from quote_cart.
   * @param {{ variant_id: string, quantity: number }} line
   * @param {{ couponCode?: string, pincode?: string, shippingMethod?: string, paymentMethod?: string, signal?: AbortSignal }} [opts]
   * @returns {Promise<import('../repositories/types.js').Quote>}
   */
  async quote(line, opts = {}) {
    const clean = cleanLine(line);
    return getRepos().pricing.quoteCart(
      { items: [clean], couponCode: opts.couponCode, pincode: opts.pincode, shippingMethod: opts.shippingMethod, paymentMethod: opts.paymentMethod },
      { signal: opts.signal },
    );
  },

  /**
   * Same input and answer as checkoutService.createOrder, for one explicit line.
   * @param {string} idempotencyKey one per checkout attempt
   * @param {{ variant_id: string, quantity: number }} line
   * @param {{ address: object|string, shippingMethod?: string, paymentMethod: 'online'|'cod', couponCode?: string, captchaToken?: string, guestEmail?: string }} input
   */
  async createOrder(idempotencyKey, line, input = {}, opts = {}) {
    if (typeof idempotencyKey !== 'string' || idempotencyKey.length < 16) throw new AppError('VALIDATION_FAILED', 'Start the checkout again.');
    if (input.paymentMethod !== 'online' && input.paymentMethod !== 'cod') {
      throw new AppError('VALIDATION_FAILED', 'Choose how you want to pay.', { field: 'paymentMethod' });
    }
    const clean = cleanLine(line);
    const address = await resolveAddress(input.address);
    const session = authService.getSession();
    const email = session?.email || String(input.guestEmail ?? '').trim();
    if (!isEmail(email)) throw new AppError('VALIDATION_FAILED', 'Enter a valid email address.', { field: 'guestEmail' });

    const shippingMethod = input.shippingMethod || 'standard';
    const quote = await getRepos().pricing.quoteCart(
      { items: [clean], couponCode: input.couponCode, pincode: address.pincode, shippingMethod, paymentMethod: input.paymentMethod },
      { signal: opts.signal },
    );
    assertOrderable(quote);

    return getRepos().order.createOrder(
      {
        idempotencyKey,
        items: [clean],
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
  },
};

// END OF FILE
