// Who may see or pay an order, and the customer-safe JSON of an order.
// A caller may access an order if (a) they are signed in and it is their order, or (b) they hold the guest access token
// (the database stores only its hash). Anyone else gets NOT_FOUND, never FORBIDDEN, so order numbers cannot be probed.
// Never selects guest_access_token_hash into a response, internal_note or staff-only events.

import { adminClient } from './clients.ts';
import { AppError, fromDbError } from './errors.ts';
import { hashToken, randomToken, timingSafeEqual } from './crypto.ts';

export type Caller = { userId: string | null; accessToken: string | null };
export type OrderRef = { orderId?: string; orderNumber?: string };
export type AccessibleOrder = {
  id: string;
  order_number: string;
  user_id: string | null;
  contact_email: string;
  order_status: string;
  payment_status: string;
  payment_method: string;
};

const ORDER_COLUMNS =
  'id, order_number, order_status, payment_status, payment_method, customer_name, contact_email, currency, subtotal_minor, ' +
  'discount_total_minor, shipping_charge_minor, cod_charge_minor, tax_total_minor, total_minor, coupon_code, shipping_method, ' +
  'tax_breakup, shipping_address, billing_address, placed_at, confirmed_at, packed_at, shipped_at, delivered_at, cancelled_at, ' +
  'courier_name, tracking_number, tracking_url, invoice_number';
const ITEM_COLUMNS =
  'id, product_id, variant_id, product_name, sku, color, size, image_path, unit_price_minor, compare_at_minor, quantity, ' +
  'line_subtotal_minor, line_discount_minor, tax_minor';

/** A new guest access token (shown to the guest once) and the hash the database keeps. */
export async function newGuestToken(): Promise<{ token: string; hash: string }> {
  const token = randomToken(32);
  return { token, hash: await hashToken(token) };
}

/** Finds the order and checks the caller owns it. Throws NOT_FOUND for "no such order" AND "not yours". */
export async function findOrderForCaller(ref: OrderRef, caller: Caller): Promise<AccessibleOrder> {
  let query = adminClient()
    .from('orders')
    .select('id, order_number, user_id, contact_email, order_status, payment_status, payment_method, guest_access_token_hash');
  if (ref.orderId) query = query.eq('id', ref.orderId);
  else if (ref.orderNumber) query = query.eq('order_number', ref.orderNumber);
  else throw new AppError('VALIDATION_FAILED', 'Please say which order.');

  const { data, error } = await query.maybeSingle();
  if (error) throw fromDbError(error);
  if (!data) throw new AppError('NOT_FOUND');

  const isOwner = caller.userId !== null && data.user_id === caller.userId;
  let hasToken = false;
  if (!isOwner && caller.accessToken && data.guest_access_token_hash) {
    hasToken = timingSafeEqual(await hashToken(caller.accessToken), data.guest_access_token_hash as string);
  }
  if (!isOwner && !hasToken) throw new AppError('NOT_FOUND');

  return {
    id: data.id,
    order_number: data.order_number,
    user_id: data.user_id,
    contact_email: data.contact_email,
    order_status: data.order_status,
    payment_status: data.payment_status,
    payment_method: data.payment_method,
  };
}

/** The order as the customer may see it: totals, items, address, tracking and customer-visible history only. */
export async function customerOrderJson(orderId: string): Promise<Record<string, unknown>> {
  const db = adminClient();
  const [orderRes, itemsRes, eventsRes] = await Promise.all([
    db.from('orders').select(ORDER_COLUMNS).eq('id', orderId).maybeSingle(),
    db.from('order_items').select(ITEM_COLUMNS).eq('order_id', orderId).order('created_at', { ascending: true }),
    db
      .from('order_events')
      .select('event_type, to_status, created_at')
      .eq('order_id', orderId)
      .eq('visibility', 'customer')
      .order('created_at', { ascending: true }),
  ]);
  if (orderRes.error) throw fromDbError(orderRes.error);
  if (itemsRes.error) throw fromDbError(itemsRes.error);
  if (eventsRes.error) throw fromDbError(eventsRes.error);
  if (!orderRes.data) throw new AppError('NOT_FOUND');
  return { ...(orderRes.data as unknown as Record<string, unknown>), items: itemsRes.data || [], events: eventsRes.data || [] };
}

// END OF FILE
