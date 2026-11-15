/**
 * checkout-source.js (PLAN_P5 025, added): ONE interface for the checkout page, whether the order comes from the cart or from
 * "Buy now" (/checkout?buy_now=<variantId>:<qty>, D11). The page never needs to know which.
 *
 *  - Every number still comes from the server (quote_cart). Nothing here adds up a price.
 *  - Cart source: uses cartService and checkoutService. checkoutService empties the cart only after COD order creation or
 *    after the server says "paid".
 *  - Buy Now source: uses buyNowService. The cart is NEVER touched. This is why confirmPayment does not go through
 *    checkoutService for Buy Now: checkoutService.confirmPayment would clear the cart.
 *
 * Methods have the shapes payment-flow.js (005) expects: createOrder(key, input), startPayment, openWindow, confirmPayment.
 */
import { getRepos } from '../../repositories/registry.js';
import { buyNowService } from '../../services/buy-now-service.js';
import { cartService } from '../../services/cart-service.js';
import { checkoutService } from '../../services/checkout-service.js';

/**
 * @param {{ buyNow?: { variant_id: string, quantity: number } | null }} [options] buyNow: the parsed Buy Now line (parseBuyNow)
 * @returns {{
 *   kind: 'cart'|'buy_now',
 *   buyNowLine: { variant_id: string, quantity: number }|null,
 *   isEmpty: () => boolean,
 *   lineKey: () => string,
 *   quote: (opts?: { couponCode?: string, pincode?: string, shippingMethod?: string, paymentMethod?: string, signal?: AbortSignal }) => Promise<object>,
 *   createOrder: (key: string, input: object, opts?: object) => Promise<object>,
 *   startPayment: (orderId: string, accessToken?: string) => Promise<object>,
 *   openWindow: (payment: object, prefill?: object) => Promise<object>,
 *   confirmPayment: (orderId: string, result: object, accessToken?: string) => Promise<{ confirmed: boolean, status: string }>,
 *   subscribe: (handler: () => void) => () => void,
 * }}
 */
export function createCheckoutSource({ buyNow = null } = {}) {
  if (!buyNow) {
    return {
      kind: 'cart',
      buyNowLine: null,
      isEmpty: () => cartService.count() === 0,
      /** Text that changes when WHAT is being ordered changes (used for the idempotency key). */
      lineKey: () =>
        cartService
          .getLines()
          .map((l) => `${l.variant_id}:${l.quantity}`)
          .sort()
          .join(','),
      quote: (opts = {}) => cartService.quote(opts),
      createOrder: (key, input, opts) => checkoutService.createOrder(key, input, opts),
      startPayment: (orderId, accessToken) => checkoutService.startPayment(orderId, accessToken),
      openWindow: (payment, prefill) => checkoutService.openPaymentWindow(payment, prefill),
      confirmPayment: (orderId, result, accessToken) => checkoutService.confirmPayment(orderId, result, accessToken),
      subscribe: (handler) => cartService.subscribe(handler),
    };
  }

  const line = { variant_id: buyNow.variant_id, quantity: buyNow.quantity };
  return {
    kind: 'buy_now',
    buyNowLine: line,
    isEmpty: () => false,
    lineKey: () => `${line.variant_id}:${line.quantity}`,
    quote: (opts = {}) => buyNowService.quote(line, opts),
    createOrder: (key, input, opts) => buyNowService.createOrder(key, line, input, opts),
    startPayment: (orderId, accessToken) => checkoutService.startPayment(orderId, accessToken), // does not touch the cart
    openWindow: (payment, prefill) => checkoutService.openPaymentWindow(payment, prefill), // does not touch the cart
    async confirmPayment(orderId, result, accessToken) {
      const answer = await getRepos().payment.verifyPayment(orderId, result, accessToken);
      return { confirmed: answer?.status === 'paid', status: answer?.status ?? 'pending' };
    },
    subscribe: () => () => {}, // a Buy Now line does not change under the page
  };
}

// END OF FILE
