/**
 * OrderRepository (CONTRACTS section 5) on Supabase.
 *
 *  - createOrder      -> Edge Function create-order (the browser never sets a price; it only sends the total it SAW)
 *  - startPayment     -> Edge Function start-payment (opens or retries the Razorpay order of an existing pending order)
 *  - listMine/getMine/getForConfirmation (signed-in) -> reads through RLS, with NAMED columns only
 *  - lookupGuest/track -> Edge Function lookup-guest-order (order number + checkout email + CAPTCHA)
 *  - cancel           -> Edge Function cancel-order (before packing: cancelled at once; packed: a request for staff; D17)
 *  - guest confirmation by access token -> Edge Function get-order-by-token (order number + access token)
 *
 * Never select('*') on orders (CONTRACTS 6b rule 2). internal_note, attention_reason and
 * requires_attention are staff-only and are deliberately never selected here (P2-12).
 */
import { AppError } from '../../../core/errors.js';
import { getClient } from './client.js';
import { callFunction } from './functions.js';
import { run, runWithCount, publicUrl, BUCKETS } from './query.js';

export const ORDER_PAGE_SIZE = 10;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ORDER_COLUMNS = [
  'id', 'order_number', 'placed_at', 'order_status', 'payment_status', 'payment_method', 'currency',
  'subtotal_minor', 'discount_total_minor', 'shipping_charge_minor', 'cod_charge_minor', 'tax_total_minor', 'total_minor',
  'coupon_code', 'shipping_method', 'tax_breakup', 'shipping_address',
  'courier_name', 'tracking_number', 'tracking_url',
  'confirmed_at', 'shipped_at', 'delivered_at', 'cancelled_at', 'cancellation_reason', 'invoice_number',
].join(', ');

const ITEM_COLUMNS =
  'id, product_id, variant_id, product_name, sku, color, size, image_path, unit_price_minor, compare_at_minor, quantity, line_subtotal_minor, line_discount_minor, tax_minor';

async function signedInUserId() {
  const { data } = await getClient().auth.getSession();
  return data?.session?.user?.id ?? null;
}

function toItem(r) {
  return {
    id: r.id,
    product_id: r.product_id ?? null,
    variant_id: r.variant_id ?? null,
    name: r.product_name,
    sku: r.sku,
    color: r.color,
    size: r.size,
    image_url: publicUrl(BUCKETS.products, r.image_path),
    unit_price_minor: Number(r.unit_price_minor),
    compare_at_minor: r.compare_at_minor === null || r.compare_at_minor === undefined ? null : Number(r.compare_at_minor),
    discount_minor: Number(r.line_discount_minor),
    tax_minor: Number(r.tax_minor),
    quantity: r.quantity,
  };
}

function toOrder(row, items, events) {
  const a = row.shipping_address ?? {};
  return {
    id: row.id,
    order_number: row.order_number,
    placed_at: row.placed_at,
    order_status: row.order_status,
    payment_status: row.payment_status,
    payment_method: row.payment_method,
    items: items.map(toItem),
    totals: {
      subtotal_minor: Number(row.subtotal_minor),
      discount_total_minor: Number(row.discount_total_minor),
      shipping: { method: row.shipping_method ?? null, charge_minor: Number(row.shipping_charge_minor) },
      cod_charge_minor: Number(row.cod_charge_minor),
      tax: { total_minor: Number(row.tax_total_minor), breakup: row.tax_breakup ?? [] },
      total_minor: Number(row.total_minor),
      currency: row.currency,
    },
    coupon_code: row.coupon_code ?? null,
    address: {
      full_name: a.full_name ?? '',
      phone: a.phone ?? '',
      line1: a.line1 ?? '',
      line2: a.line2 ?? null,
      landmark: a.landmark ?? null,
      city: a.city ?? '',
      state: a.state ?? '',
      pincode: a.pincode ?? '',
    },
    tracking:
      row.courier_name && row.tracking_number
        ? { carrier: row.courier_name, number: row.tracking_number, url: row.tracking_url ?? null }
        : undefined,
    invoice_number: row.invoice_number ?? null,
    confirmed_at: row.confirmed_at ?? null,
    shipped_at: row.shipped_at ?? null,
    delivered_at: row.delivered_at ?? null,
    cancelled_at: row.cancelled_at ?? null,
    cancellation_reason: row.cancellation_reason ?? null,
    events: (events ?? []).map((e) => ({ type: e.event_type, to_status: e.to_status ?? null, at: e.created_at })),
  };
}

/** The Edge Functions send the order as customer-safe database columns (+ items, events). Turn it into the app's order shape. */
function fromServerOrder(json) {
  return toOrder(json, Array.isArray(json?.items) ? json.items : [], Array.isArray(json?.events) ? json.events : []);
}

/** @returns {import('../../../repositories/types.js').OrderRepository} */
export function createOrderRepository() {
  const client = () => getClient();

  async function readFull(filterColumn, value, signal) {
    const row = await run(client().from('orders').select(ORDER_COLUMNS).eq(filterColumn, value), signal, 'maybe');
    if (!row) return null;
    const [items, events] = await Promise.all([
      run(client().from('order_items').select(ITEM_COLUMNS).eq('order_id', row.id).order('created_at'), signal),
      run(
        client()
          .from('order_events')
          .select('event_type, to_status, created_at')
          .eq('order_id', row.id)
          .eq('visibility', 'customer')
          .order('created_at'),
        signal,
      ),
    ]);
    return toOrder(row, items ?? [], events ?? []);
  }

  return {
    /**
     * @param {{ idempotencyKey: string, items: Array<{variant_id: string, quantity: number}>,
     *           customer: {name: string, email: string, phone: string}, shippingAddress: object, billingAddress?: object|null,
     *           couponCode?: string|null, shippingMethod?: string, paymentMethod: 'online'|'cod',
     *           expectedTotalMinor?: number, captchaToken?: string }} input
     */
    async createOrder(input, opts = {}) {
      const data = await callFunction(
        'create-order',
        {
          idempotency_key: input?.idempotencyKey,
          items: input?.items,
          customer: input?.customer,
          shipping_address: input?.shippingAddress,
          billing_address: input?.billingAddress ?? undefined,
          coupon_code: input?.couponCode || undefined,
          shipping_method: input?.shippingMethod || undefined,
          payment_method: input?.paymentMethod,
          expected_total_minor: input?.expectedTotalMinor,
          captcha_token: input?.captchaToken,
        },
        { signal: opts.signal },
      );
      if (!data?.order_id) throw new AppError('SERVER_ERROR');
      return {
        orderId: data.order_id,
        orderNumber: data.order_number,
        orderStatus: data.order_status,
        paymentMethod: data.payment_method,
        totalMinor: Number(data.total_minor),
        expiresAt: data.expires_at ?? null,
        alreadyExists: Boolean(data.already_exists),
        accessToken: data.access_token ?? undefined,
        /** What the browser needs to open Razorpay (online orders), or null. Passed through unchanged. */
        payment: data.payment ?? null,
        /** Order exists but Razorpay could not start: the page must offer "try again" (start-payment). */
        paymentError: data.payment_error ?? null,
      };
    },

    /**
     * Asks the server to start (or retry) online payment for an existing pending order (Edge Function start-payment).
     * Guests must pass the access token they got from createOrder.
     * Checked against the header of start-payment/index.ts: takes { order_id, access_token? } and answers
     * { payment: { key_id, provider_order_id, amount_minor, currency, order_number } }.
     * @returns {Promise<{ razorpayOrderId: string, keyId: string, amount_minor: number, currency: string, orderNumber: string|null }>}
     */
    async startPayment(orderId, accessToken, opts = {}) {
      if (typeof orderId !== 'string' || !orderId) throw new AppError('NOT_FOUND');
      const data = await callFunction(
        'start-payment',
        { order_id: orderId, access_token: accessToken || undefined },
        { signal: opts.signal },
      );
      const p = data?.payment;
      const amount = Number(p?.amount_minor);
      if (!p?.key_id || !p?.provider_order_id || !Number.isSafeInteger(amount)) {
        throw new AppError('PAYMENT_FAILED', 'Online payment could not be started. Please try again.');
      }
      return {
        razorpayOrderId: p.provider_order_id,
        keyId: p.key_id,
        amount_minor: amount,
        currency: p.currency || 'INR',
        orderNumber: p.order_number ?? null,
      };
    },

    async listMine(query = {}, opts = {}) {
      const page = Number.isInteger(query?.page) && query.page >= 1 ? query.page : 1;
      const from = (page - 1) * ORDER_PAGE_SIZE;
      const userId = await signedInUserId();
      if (!userId) throw new AppError('AUTH_REQUIRED');
      const { data, count } = await runWithCount(
        client()
          .from('orders')
          .select(
            'id, order_number, placed_at, order_status, payment_status, payment_method, total_minor, order_items(product_name, color, size, image_path, quantity)',
            { count: 'exact' },
          )
          .eq('user_id', userId)
          .order('placed_at', { ascending: false })
          .range(from, from + ORDER_PAGE_SIZE - 1),
        opts.signal,
      );
      return {
        items: data.map((r) => ({
          id: r.id,
          order_number: r.order_number,
          placed_at: r.placed_at,
          order_status: r.order_status,
          payment_status: r.payment_status,
          payment_method: r.payment_method,
          total_minor: Number(r.total_minor),
          item_count: (r.order_items ?? []).reduce((n, i) => n + i.quantity, 0),
          thumbnails: (r.order_items ?? []).slice(0, 3).map((i) => ({ name: i.product_name, image_url: publicUrl(BUCKETS.products, i.image_path) })),
        })),
        page,
        pageCount: Math.max(1, Math.ceil(count / ORDER_PAGE_SIZE)),
        total: count,
      };
    },

    async getMine(orderId, opts = {}) {
      if (typeof orderId !== 'string' || !orderId) throw new AppError('NOT_FOUND');
      if (!(await signedInUserId())) throw new AppError('AUTH_REQUIRED');
      const order = await readFull('id', orderId, opts.signal);
      if (!order) throw new AppError('NOT_FOUND');
      return order;
    },

    /** Signed-in customers: their own order by number. Guests (or a signed-in person who does not own it): the access token, via get-order-by-token. */
    async getForConfirmation(orderNumber, accessToken, opts = {}) {
      if (typeof orderNumber !== 'string' || !orderNumber) throw new AppError('NOT_FOUND');
      if (await signedInUserId()) {
        const order = await readFull('order_number', orderNumber.trim().toUpperCase(), opts.signal);
        if (order) return order;
      }
      if (typeof accessToken === 'string' && accessToken.trim()) {
        const data = await callFunction(
          'get-order-by-token',
          { order_number: orderNumber.trim().toUpperCase(), access_token: accessToken.trim() },
          { signal: opts.signal },
        );
        if (!data?.order) throw new AppError('NOT_FOUND');
        return fromServerOrder(data.order);
      }
      throw new AppError('NOT_FOUND');
    },

    /** Guest (or anyone) finds an order with its number and the checkout email. */
    async lookupGuest(orderNumber, email, captchaToken, opts = {}) {
      const number = typeof orderNumber === 'string' ? orderNumber.trim().toUpperCase() : '';
      const mail = typeof email === 'string' ? email.trim() : '';
      if (!number || !EMAIL.test(mail)) throw new AppError('VALIDATION_FAILED', 'Enter the order number and the email used at checkout.');
      const data = await callFunction(
        'lookup-guest-order',
        { order_number: number, email: mail, captcha_token: captchaToken },
        { signal: opts.signal },
      );
      if (!data?.order) throw new AppError('NOT_FOUND', 'We could not find an order with those details.');
      return fromServerOrder(data.order);
    },

    /** Order tracking page: same proof as lookupGuest. Only an email is accepted as contact. */
    async track(orderNumber, contact, captchaToken, opts = {}) {
      if (typeof contact !== 'string' || !EMAIL.test(contact.trim())) {
        throw new AppError('VALIDATION_FAILED', 'Enter the email address used at checkout.');
      }
      return this.lookupGuest(orderNumber, contact, captchaToken, opts);
    },

    /**
     * Signed-in customer cancels their own order (Edge Function cancel-order; the rules live in transition_order).
     * @param {string} orderId
     * @param {string} reason 3 to 500 characters
     * @returns {Promise<{ orderId: string, fromStatus: string, toStatus: string, changed: boolean, requested: boolean }>}
     *   requested = true means the order was already packed: only a request for staff was recorded.
     */
    async cancel(orderId, reason, opts = {}) {
      if (typeof orderId !== 'string' || !orderId) throw new AppError('NOT_FOUND');
      const text = typeof reason === 'string' ? reason.trim() : '';
      if (text.length < 3 || text.length > 500) {
        throw new AppError('VALIDATION_FAILED', 'Please tell us why, in 3 to 500 characters.', { field: 'reason' });
      }
      const data = await callFunction('cancel-order', { order_id: orderId, reason: text }, { signal: opts.signal });
      const r = data?.result;
      if (!r?.order_id) throw new AppError('SERVER_ERROR');
      return {
        orderId: r.order_id,
        fromStatus: r.from_status,
        toStatus: r.to_status,
        changed: Boolean(r.changed),
        requested: Boolean(r.requested),
      };
    },
  };
}

// END OF FILE
