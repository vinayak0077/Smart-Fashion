/**
 * orderService (CONTRACTS section 4).
 *
 * cancelOrder works only once the server function for it exists (DECISIONS_LOG P2-10); until then the
 * repository throws SERVER_ERROR "not available yet", and this service passes that on. It never pretends to succeed.
 */
import { AppError } from '../core/errors.js';
import { isEmail } from '../core/validate.js';
import { getRepos } from '../repositories/registry.js';

function checkText(value, message) {
  if (typeof value !== 'string' || !value.trim()) throw new AppError('VALIDATION_FAILED', message);
}

export const orderService = {
  /** @returns {Promise<{ items: object[], page: number, pageCount: number, total: number }>} */
  async listMyOrders({ page = 1 } = {}, opts = {}) {
    const safePage = Number.isInteger(page) && page >= 1 ? page : 1;
    return getRepos().order.listMine({ page: safePage }, opts);
  },

  /** @returns {Promise<import('../repositories/types.js').Order>} */
  async getMyOrder(id, opts = {}) {
    if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
    return getRepos().order.getMine(id, opts);
  },

  async cancelOrder(id, reason, opts = {}) {
    if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
    checkText(reason, 'Tell us why you are cancelling.');
    return getRepos().order.cancel(id, reason.trim().slice(0, 500), opts);
  },

  /** Order tracking page: order number + the email used at checkout. */
  async trackOrder(orderNumber, contact, captchaToken, opts = {}) {
    checkText(orderNumber, 'Enter your order number.');
    if (!isEmail(contact)) throw new AppError('VALIDATION_FAILED', 'Enter the email address used at checkout.', { field: 'contact' });
    return getRepos().order.track(orderNumber, contact, captchaToken, opts);
  },

  /** Guest order lookup: order number + checkout email + CAPTCHA. */
  async lookupGuestOrder(orderNumber, email, captchaToken, opts = {}) {
    checkText(orderNumber, 'Enter your order number.');
    if (!isEmail(email)) throw new AppError('VALIDATION_FAILED', 'Enter the email address used at checkout.', { field: 'email' });
    return getRepos().order.lookupGuest(orderNumber, email, captchaToken, opts);
  },
};

// END OF FILE
