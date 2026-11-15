/**
 * returnService (CONTRACTS section 4).
 * Submitting goes to the Edge Function submit-return (all rules live in the database function create_return_tx):
 * own delivered order, inside the return window, quantities within what was bought, same key twice = same request.
 * The input matches buildSubmission() in pages/lib/return-flow-state.js, plus the order id.
 */
import { AppError } from '../core/errors.js';
import { getRepos } from '../repositories/registry.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINES = 50;

export const returnService = {
  /** @returns {Promise<{ eligible: boolean, reason?: string, allowedTypes: string[] }>} */
  async getEligibility(orderItemId, opts = {}) {
    if (typeof orderItemId !== 'string' || !orderItemId) throw new AppError('NOT_FOUND');
    return getRepos().returns.getEligibility(orderItemId, opts);
  },

  /**
   * @param {{ orderId: string, items: Array<{ order_item_id: string, quantity: number }>, reason: string, comment?: string,
   *           evidencePaths?: string[] }} input  items, reason and comment come from buildSubmission(state)
   * @param {string} idempotencyKey a uuid (crypto.randomUUID()), one per form
   * @returns {Promise<{ returnId: string, status: string, created: boolean }>}
   */
  async submitRequest(input = {}, idempotencyKey, opts = {}) {
    if (typeof idempotencyKey !== 'string' || !UUID.test(idempotencyKey)) {
      throw new AppError('VALIDATION_FAILED', 'Please reload the page and try again.');
    }
    if (typeof input.orderId !== 'string' || !input.orderId) throw new AppError('NOT_FOUND');
    const items = Array.isArray(input.items) ? input.items : [];
    if (items.length === 0 || items.length > MAX_LINES) {
      throw new AppError('VALIDATION_FAILED', 'Choose at least one item to return.', { field: 'items' });
    }
    for (const line of items) {
      if (typeof line?.order_item_id !== 'string' || !Number.isInteger(line.quantity) || line.quantity < 1) {
        throw new AppError('VALIDATION_FAILED', 'Choose the items and how many.', { field: 'items' });
      }
    }
    if (typeof input.reason !== 'string' || !input.reason.trim()) throw new AppError('VALIDATION_FAILED', 'Tell us the reason.', { field: 'reason' });
    return getRepos().returns.submit(
      {
        orderId: input.orderId,
        reasonCode: input.reason.trim().slice(0, 40),
        reasonText: typeof input.comment === 'string' ? input.comment.trim().slice(0, 2000) : undefined,
        items: items.map((l) => ({ order_item_id: l.order_item_id, quantity: l.quantity })),
        evidencePaths: Array.isArray(input.evidencePaths) ? input.evidencePaths.slice(0, 5) : undefined,
      },
      idempotencyKey,
      opts,
    );
  },

  /** @returns {Promise<import('../repositories/types.js').ReturnRequest[]>} */
  async listMyRequests(opts = {}) {
    return getRepos().returns.listMine(opts);
  },
};

// END OF FILE
