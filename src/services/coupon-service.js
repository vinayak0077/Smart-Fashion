/**
 * couponService (CONTRACTS section 4). PREVIEW ONLY: the server decides at checkout.
 *
 * A preview asks quote_cart (through the pricing repository) with the coupon code.
 * Nothing is calculated in the browser. Rate limiting (20 checks per 10 minutes) is enforced by the database;
 * a RATE_LIMITED answer comes back inside quote.coupon.error_code and is passed on unchanged.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';

const CODE = /^[A-Za-z0-9_-]{2,40}$/;

export const couponService = {
  /**
   * @param {string} code
   * @param {import('../repositories/types.js').CartLine[]} cartLines
   * @returns {Promise<import('../repositories/types.js').Quote['coupon']>}
   */
  async previewCoupon(code, cartLines, opts = {}) {
    const text = typeof code === 'string' ? code.trim().toUpperCase() : '';
    if (!CODE.test(text)) throw new AppError('COUPON_INVALID', 'Enter a valid coupon code.');
    const items = (Array.isArray(cartLines) ? cartLines : [])
      .filter((l) => typeof l?.variant_id === 'string' && Number.isInteger(l?.quantity) && l.quantity > 0)
      .map((l) => ({ variant_id: l.variant_id, quantity: l.quantity }));
    if (items.length === 0) throw new AppError('VALIDATION_FAILED', 'Add something to your cart first.');
    const quote = await getRepos().pricing.quoteCart({
      items,
      couponCode: text,
      pincode: opts.pincode || undefined,
      shippingMethod: opts.shippingMethod || undefined,
      paymentMethod: opts.paymentMethod || undefined,
      signal: opts.signal,
    });
    return quote.coupon ?? { code: text, valid: false, error_code: 'COUPON_INVALID', discount_minor: 0 };
  },
};

// END OF FILE
