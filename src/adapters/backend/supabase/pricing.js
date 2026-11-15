/**
 * PricingRepository: the browser asks the database function quote_cart (CONTRACTS 6c).
 * No price, discount, tax or shipping rule exists here. Only the lines (variant_id, quantity) are sent.
 * Called with POST (supabase-js .rpc does) because quote_cart records coupon-check hits.
 */
import { getClient } from './client.js';
import { unwrap, toAppError } from './errors.js';
import { AppError } from '../../../core/errors.js';

const MAX_LINES = 50;

/**
 * @param {unknown} items
 * @returns {{ variant_id: string, quantity: number }[]}
 */
function cleanItems(items) {
  if (!Array.isArray(items)) throw new AppError('VALIDATION_FAILED', 'Your cart is empty.');
  const lines = items
    .map((l) => ({ variant_id: String(l?.variant_id ?? ''), quantity: Number(l?.quantity) }))
    .filter((l) => l.variant_id && Number.isInteger(l.quantity) && l.quantity > 0)
    .slice(0, MAX_LINES)
    .map((l) => ({ variant_id: l.variant_id, quantity: Math.min(l.quantity, 100) }));
  return lines;
}

export function createPricingRepository() {
  return {
    /**
     * @param {{ items: {variant_id:string, quantity:number}[], couponCode?: string, pincode?: string, shippingMethod?: string, paymentMethod?: string }} args
     * @param {{ signal?: AbortSignal }} [opts]
     * @returns {Promise<import('../../../repositories/types.js').Quote>}
     */
    async quoteCart(args, opts = {}) {
      const items = cleanItems(args?.items);
      if (items.length === 0) {
        return emptyQuote();
      }
      let query = getClient().rpc('quote_cart', {
        items,
        coupon_code: args.couponCode?.trim() || null,
        pincode: args.pincode?.trim() || null,
        shipping_method: args.shippingMethod || null,
        payment_method: args.paymentMethod || null,
      });
      if (opts.signal) query = query.abortSignal(opts.signal);
      try {
        return unwrap(await query);
      } catch (err) {
        throw err instanceof AppError ? err : toAppError(err);
      }
    },
  };
}

/** What an empty cart looks like. A display value only; no rule is applied. */
function emptyQuote() {
  return {
    lines: [],
    coupon: null,
    shipping: { method: 'standard', charge_minor: 0, estimated_min_days: 0, estimated_max_days: 0, serviceable: false, reason: 'pincode_required' },
    cod_charge_minor: 0,
    tax: { total_minor: 0, breakup: [] },
    subtotal_minor: 0,
    discount_total_minor: 0,
    total_minor: 0,
    currency: 'INR',
    setup_issues: [],
  };
}

// END OF FILE
