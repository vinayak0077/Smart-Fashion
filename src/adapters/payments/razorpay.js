/**
 * PaymentGateway for Razorpay hosted checkout (D08).
 *
 * The browser only opens Razorpay's own window. Card data never touches this site.
 * What the window returns is NOT proof of payment: verifyPayment() sends it to the Edge Function
 * verify-payment, and only that answer says whether the order is paid.
 *
 * Checked against the header of supabase/functions/verify-payment/index.ts (PLAN_P5 028): the function takes
 * { order_id, access_token?, razorpay_order_id, razorpay_payment_id, razorpay_signature }
 * and answers { status: 'paid' | 'pending' | 'failed' }.
 */
import { AppError } from '../../core/errors.js';
import { callFunction } from '../backend/supabase/functions.js';

const SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
let scriptPromise = null;

/** Loads Razorpay's script once. */
function loadScript() {
  if (typeof window === 'undefined') return Promise.reject(new AppError('NETWORK'));
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = SCRIPT_URL;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      scriptPromise = null;
      reject(new AppError('PAYMENT_FAILED', 'The payment window could not load. Check your connection and try again.'));
    };
    document.head.appendChild(el);
  });
  return scriptPromise;
}

export function createPaymentGateway() {
  return {
    /**
     * Opens the hosted checkout.
     * @param {{ keyId: string, razorpayOrderId: string, amount_minor: number, currency: string,
     *           name?: string, description?: string, prefill?: { name?: string, email?: string, contact?: string } }} opts
     * @returns {Promise<{ razorpay_order_id: string, razorpay_payment_id: string, razorpay_signature: string }>}
     *   resolves when the window reports a result; rejects with PAYMENT_FAILED when the person closes it or it fails.
     */
    async openCheckout(opts) {
      if (!opts?.keyId || !opts?.razorpayOrderId) throw new AppError('CONFIG_MISSING', 'Online payment is not set up yet.');
      await loadScript();
      return new Promise((resolve, reject) => {
        const rzp = new window.Razorpay({
          key: opts.keyId,
          order_id: opts.razorpayOrderId,
          amount: opts.amount_minor,
          currency: opts.currency || 'INR',
          name: opts.name || 'Smart Fashion',
          description: opts.description || '',
          prefill: opts.prefill || {},
          handler: (response) => resolve(response),
          modal: {
            ondismiss: () => reject(new AppError('PAYMENT_FAILED', 'The payment was not completed.', { dismissed: true })),
          },
        });
        rzp.on('payment.failed', () => reject(new AppError('PAYMENT_FAILED', 'The payment failed. You can try again.')));
        rzp.open();
      });
    },

    /**
     * Asks the SERVER whether the order is paid.
     * @param {string} orderId
     * @param {{ razorpay_order_id: string, razorpay_payment_id: string, razorpay_signature: string }} result
     * @param {string} [accessToken] guests only: the order access token (verify-payment needs it to find a guest's order)
     * @returns {Promise<{ status: 'paid'|'pending'|'failed' }>}
     */
    async verifyPayment(orderId, result, accessToken) {
      const answer = await callFunction('verify-payment', {
        order_id: orderId,
        access_token: accessToken || undefined,
        razorpay_order_id: result?.razorpay_order_id,
        razorpay_payment_id: result?.razorpay_payment_id,
        razorpay_signature: result?.razorpay_signature,
      });
      const status = answer?.status;
      return { status: status === 'paid' || status === 'failed' ? status : 'pending' };
    },
  };
}

// END OF FILE
