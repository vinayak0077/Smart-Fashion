/**
 * ReturnRepository, ReviewRepository and SupportRepository (CONTRACTS section 5) on Supabase.
 *
 * READING goes through RLS (customers read their own rows, visitors read approved reviews).
 * WRITING goes through Edge Functions only (CONTRACTS 6b rule 4): submit-return, submit-review, submit-support, reply-support.
 * The functions and their database functions decide every rule; the browser only sends what the person typed.
 *
 * getEligibility and canReview are ADVICE for the page (to show or hide a button). The server checks again.
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { callFunction } from './functions.js';
import { run, runWithCount, currentUserId } from './query.js';

export const REVIEW_PAGE_SIZE = 10;
const DEFAULT_RETURN_WINDOW_DAYS = 7;
const CLOSED_RETURN_STATUSES = ['rejected', 'closed'];

function resultOf(data) {
  const r = data?.result;
  if (!r || typeof r !== 'object') throw new AppError('SERVER_ERROR');
  return r;
}

function textOrUndefined(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function pageNumber(page) {
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

// ---------------------------------------------------------------------------------------------- returns

/** @returns {import('../../../repositories/types.js').ReturnRepository} */
export function createReturnRepository() {
  const client = () => getClient();

  return {
    /** Can this delivered item be returned? Advice only (see top of file). */
    async getEligibility(orderItemId, opts = {}) {
      if (typeof orderItemId !== 'string' || !orderItemId) throw new AppError('NOT_FOUND');
      const userId = await currentUserId();
      const item = await run(
        client()
          .from('order_items')
          .select('id, orders!inner(order_status, delivered_at, user_id)')
          .eq('id', orderItemId)
          .eq('orders.user_id', userId),
        opts.signal,
        'maybe',
      );
      if (!item) throw new AppError('NOT_FOUND');
      const order = item.orders;
      if (order.order_status !== 'delivered' || !order.delivered_at) {
        return { eligible: false, reason: 'Returns open after the order is delivered.', allowedTypes: [] };
      }
      const setting = await run(client().from('settings_public').select('value').eq('key', 'return_window_days'), opts.signal, 'maybe');
      const days = Number(setting?.value);
      const windowDays = Number.isFinite(days) && days > 0 ? days : DEFAULT_RETURN_WINDOW_DAYS;
      if (Date.now() > Date.parse(order.delivered_at) + windowDays * 86400000) {
        return { eligible: false, reason: `The ${windowDays}-day return window has closed.`, allowedTypes: [] };
      }
      const open = await run(
        client().from('return_items').select('id, return_requests!inner(status)').eq('order_item_id', orderItemId),
        opts.signal,
      );
      if ((open ?? []).some((r) => !CLOSED_RETURN_STATUSES.includes(r.return_requests?.status))) {
        return { eligible: false, reason: 'A request is already open for this item.', allowedTypes: [] };
      }
      return { eligible: true, allowedTypes: ['return', 'refund'] };
    },

    /**
     * @param {{ orderId: string, reasonCode: string, reasonText?: string, items: Array<{ order_item_id: string, quantity: number }>,
     *           evidencePaths?: string[] }} input
     * @param {string} idempotencyKey a uuid, one per form
     * @returns {Promise<{ returnId: string, status: string, created: boolean }>}
     */
    async submit(input, idempotencyKey, opts = {}) {
      const data = await callFunction(
        'submit-return',
        {
          order_id: input?.orderId,
          reason_code: input?.reasonCode,
          reason_text: textOrUndefined(input?.reasonText),
          items: input?.items,
          evidence_paths: Array.isArray(input?.evidencePaths) && input.evidencePaths.length ? input.evidencePaths : undefined,
          idempotency_key: idempotencyKey,
        },
        { signal: opts.signal },
      );
      const r = resultOf(data);
      return { returnId: r.return_id, status: r.status, created: Boolean(r.created) };
    },

    async listMine(opts = {}) {
      const userId = await currentUserId();
      const rows = await run(
        client()
          .from('return_requests')
          .select('id, order_id, request_type, status, reason_code, reason_text, created_at, return_items(order_item_id, quantity)')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(100),
        opts.signal,
      );
      return (rows ?? []).map((r) => {
        const items = (r.return_items ?? []).map((i) => ({ order_item_id: i.order_item_id, quantity: i.quantity }));
        return {
          id: r.id,
          order_id: r.order_id,
          order_item_id: items[0]?.order_item_id ?? null,
          items,
          type: r.request_type,
          status: r.status,
          reason: r.reason_text ?? r.reason_code ?? '',
          created_at: r.created_at,
        };
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------- reviews

/** @returns {import('../../../repositories/types.js').ReviewRepository} */
export function createReviewRepository() {
  const client = () => getClient();

  return {
    /** Approved reviews of one product, newest first. Every review is a verified purchase by rule (D16). */
    async listForProduct(productId, query = {}, opts = {}) {
      if (typeof productId !== 'string' || !productId) return { items: [], page: 1, pageCount: 1, total: 0 };
      const page = pageNumber(query?.page);
      const from = (page - 1) * REVIEW_PAGE_SIZE;
      const { data, count } = await runWithCount(
        client()
          .from('reviews')
          .select('id, product_id, rating, title, body, created_at, edited_at', { count: 'exact' })
          .eq('product_id', productId)
          .eq('status', 'approved')
          .order('created_at', { ascending: false })
          .range(from, from + REVIEW_PAGE_SIZE - 1),
        opts.signal,
      );
      return {
        items: data.map((r) => ({
          id: r.id,
          product_id: r.product_id,
          rating: r.rating,
          title: r.title ?? null,
          body: r.body ?? '',
          created_at: r.created_at,
          edited_at: r.edited_at ?? null,
          verified_purchase: true,
        })),
        page,
        pageCount: Math.max(1, Math.ceil(count / REVIEW_PAGE_SIZE)),
        total: count,
      };
    },

    /** True when the signed-in person has a delivered order with this product and has not reviewed it yet. Advice only. */
    async canReview(productId, opts = {}) {
      if (typeof productId !== 'string' || !productId) return false;
      let userId;
      try {
        userId = await currentUserId();
      } catch {
        return false; // not signed in
      }
      const mine = await run(
        client().from('reviews').select('id').eq('product_id', productId).eq('user_id', userId),
        opts.signal,
        'maybe',
      );
      if (mine) return false;
      const delivered = await run(
        client()
          .from('order_items')
          .select('id, orders!inner(order_status, user_id)')
          .eq('product_id', productId)
          .eq('orders.order_status', 'delivered')
          .eq('orders.user_id', userId)
          .limit(1),
        opts.signal,
      );
      return (delivered ?? []).length > 0;
    },

    /**
     * Writes a review. The same function edits it: one review per product per customer, an edit goes back to "pending" (D16).
     * @param {{ productId: string, rating: number, title?: string|null, body: string }} input
     * @param {string} idempotencyKey a uuid
     * @returns {Promise<{ reviewId: string, status: string, edited: boolean, replay: boolean }>}
     */
    async submit(input, idempotencyKey, opts = {}) {
      const data = await callFunction(
        'submit-review',
        {
          product_id: input?.productId,
          rating: input?.rating,
          title: textOrUndefined(input?.title),
          text: input?.body,
          idempotency_key: idempotencyKey,
        },
        { signal: opts.signal },
      );
      const r = resultOf(data);
      return { reviewId: r.review_id, status: r.status, edited: Boolean(r.edited), replay: Boolean(r.replay) };
    },

    /** Same input and same server function as submit (the server sees an existing review and edits it). */
    async edit(input, idempotencyKey, opts = {}) {
      return this.submit(input, idempotencyKey, opts);
    },
  };
}

// ---------------------------------------------------------------------------------------------- support

/** @returns {import('../../../repositories/types.js').SupportRepository} */
export function createSupportRepository() {
  const client = () => getClient();

  return {
    /**
     * @param {{ name: string, email: string, phone?: string, category: string, subject: string, order_number?: string,
     *           message: string, attachmentPaths?: string[], captchaToken?: string }} input  (see toSupportPayload in support-form-state.js)
     * @param {string} idempotencyKey a uuid
     * @returns {Promise<{ ticketId: string, ticketNumber: string, created: boolean }>}
     */
    async submit(input, idempotencyKey, opts = {}) {
      const data = await callFunction(
        'submit-support',
        {
          name: input?.name,
          email: input?.email,
          phone: textOrUndefined(input?.phone),
          category: input?.category,
          subject: input?.subject,
          order_number: textOrUndefined(input?.order_number),
          message: input?.message,
          attachment_paths: Array.isArray(input?.attachmentPaths) && input.attachmentPaths.length ? input.attachmentPaths : undefined,
          captcha_token: input?.captchaToken || undefined,
          idempotency_key: idempotencyKey,
        },
        { signal: opts.signal },
      );
      const r = resultOf(data);
      return { ticketId: r.ticket_id, ticketNumber: r.ticket_number, created: Boolean(r.created) };
    },

    async listMine(opts = {}) {
      const userId = await currentUserId();
      const rows = await run(
        client()
          .from('support_requests')
          .select('id, ticket_number, subject, category, status, last_message_at, created_at')
          .eq('user_id', userId)
          .order('last_message_at', { ascending: false })
          .limit(100),
        opts.signal,
      );
      return (rows ?? []).map((r) => ({
        id: r.id,
        ticket_number: r.ticket_number,
        subject: r.subject,
        category: r.category,
        status: r.status,
        last_message_at: r.last_message_at,
        created_at: r.created_at,
      }));
    },

    /** One ticket with its messages. Internal staff notes are never returned (RLS and an explicit filter). */
    async getThread(id, opts = {}) {
      if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
      const userId = await currentUserId();
      const request = await run(
        client()
          .from('support_requests')
          .select('id, ticket_number, subject, status')
          .eq('id', id)
          .eq('user_id', userId),
        opts.signal,
        'maybe',
      );
      if (!request) throw new AppError('NOT_FOUND');
      const messages = await run(
        client()
          .from('support_messages')
          .select('id, author_type, body, created_at')
          .eq('request_id', id)
          .eq('is_internal', false)
          .order('created_at'),
        opts.signal,
      );
      return {
        id: request.id,
        ticket_number: request.ticket_number,
        subject: request.subject,
        status: request.status,
        messages: (messages ?? []).map((m) => ({
          id: m.id,
          from: m.author_type === 'customer' ? 'customer' : 'staff',
          body: m.body,
          created_at: m.created_at,
        })),
      };
    },

    /**
     * A signed-in customer answers on their own ticket. The server has no idempotency key here: the page must disable the button while sending.
     * @returns {Promise<{ ticketId: string, messageId: string, status: string }>}
     */
    async reply(id, body, _idempotencyKey, opts = {}) {
      if (typeof id !== 'string' || !id) throw new AppError('NOT_FOUND');
      const data = await callFunction('reply-support', { ticket_id: id, text: body }, { signal: opts.signal });
      const r = resultOf(data);
      return { ticketId: r.ticket_id, messageId: r.message_id, status: r.status };
    },
  };
}

// END OF FILE
