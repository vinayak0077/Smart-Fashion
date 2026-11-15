/**
 * supportService (CONTRACTS section 4).
 * Requests go to submit-support (guests and signed-in customers), replies to reply-support (signed-in only).
 * The input of submitRequest is the object made by toSupportPayload() in pages/lib/support-form-state.js:
 * { name, email, phone, category, subject, order_number, message }, plus captchaToken (guests) and attachmentPaths (signed-in only).
 * The server checks everything again and links an order number only when it really belongs to the sender.
 */
import { AppError } from '../core/errors.js';
import { isBlank, isEmail } from '../core/validate.js';
import { getRepos } from '../repositories/registry.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkKey(key) {
  if (typeof key !== 'string' || !UUID.test(key)) {
    throw new AppError('VALIDATION_FAILED', 'Please reload the page and try again.');
  }
}

export const supportService = {
  /**
   * @param {{ name: string, email?: string, phone?: string, category: string, subject: string, order_number?: string, message: string,
   *           captchaToken?: string, attachmentPaths?: string[] }} input
   *   Signed-in customers may leave email empty (their account email is used); guests must give one.
   * @param {string} idempotencyKey a uuid (crypto.randomUUID())
   * @returns {Promise<{ ticketId: string, ticketNumber: string, created: boolean }>}
   */
  async submitRequest(input = {}, idempotencyKey, opts = {}) {
    checkKey(idempotencyKey);
    if (isBlank(input.name)) throw new AppError('VALIDATION_FAILED', 'Enter your name.', { field: 'name' });
    if (isBlank(input.subject)) throw new AppError('VALIDATION_FAILED', 'Enter a subject.', { field: 'subject' });
    if (isBlank(input.message) || String(input.message).trim().length < 10) {
      throw new AppError('VALIDATION_FAILED', 'Write at least 10 characters.', { field: 'message' });
    }
    const session = await getRepos().auth.getSession();
    const email = isBlank(input.email) ? session?.email : String(input.email).trim();
    if (!isEmail(email)) throw new AppError('VALIDATION_FAILED', 'Enter a valid email address.', { field: 'email' });
    return getRepos().support.submit(
      {
        name: String(input.name).trim().slice(0, 100),
        email,
        phone: isBlank(input.phone) ? undefined : String(input.phone).trim(),
        category: isBlank(input.category) ? 'other' : String(input.category).trim(),
        subject: String(input.subject).trim().slice(0, 200),
        order_number: isBlank(input.order_number) ? undefined : String(input.order_number).trim(),
        message: String(input.message).trim().slice(0, 2000),
        captchaToken: session ? undefined : input.captchaToken,
        attachmentPaths: session && Array.isArray(input.attachmentPaths) ? input.attachmentPaths.slice(0, 3) : undefined,
      },
      idempotencyKey,
      opts,
    );
  },

  /** @returns {Promise<object[]>} */
  async listMyRequests(opts = {}) {
    return getRepos().support.listMine(opts);
  },

  /** @returns {Promise<import('../repositories/types.js').SupportThread>} */
  async getThread(id, opts = {}) {
    if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
    return getRepos().support.getThread(id, opts);
  },

  /**
   * @returns {Promise<{ ticketId: string, messageId: string, status: string }>}
   * The server has no idempotency key for replies: the page must disable the button while sending.
   */
  async reply(id, body, idempotencyKey, opts = {}) {
    if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
    if (isBlank(body) || String(body).trim().length < 2) {
      throw new AppError('VALIDATION_FAILED', 'Write your message.', { field: 'body' });
    }
    return getRepos().support.reply(id, String(body).trim().slice(0, 2000), idempotencyKey, opts);
  },
};

// END OF FILE
