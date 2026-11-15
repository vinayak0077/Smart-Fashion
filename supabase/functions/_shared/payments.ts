// Payment logic shared by start-payment / create-order, verify-payment and razorpay-webhook.
// Rules (PART 3.3, 3.4): an online payment becomes "paid" ONLY here, and only after a verified signature
// (checkout signature + Razorpay's own answer, or a verified webhook). The amount must equal OUR stored amount.
// Every step can safely run twice (replays, double clicks): the second run changes nothing.

import { adminClient } from './clients.ts';
import { AppError, fromDbError, logError } from './errors.ts';
import { createRazorpayOrder } from './razorpay.ts';
import { requireEnv } from './env.ts';
import { runAfterPaid } from './after-paid.ts';

export type PaymentSource = 'checkout' | 'webhook';

export type RazorpayCheckoutPayload = {
  key_id: string;
  provider_order_id: string;
  amount_minor: number;
  currency: 'INR';
  order_number: string;
};

type PaymentRow = {
  id: string;
  order_id: string;
  status: string;
  amount_minor: number | string;
  provider_payment_id: string | null;
};

// ---------------------------------------------------------------------------
// start (or restart) an online payment on a pending order
// ---------------------------------------------------------------------------
/**
 * Creates the Razorpay order for an unpaid online order, or re-uses the open one (so the customer can retry).
 * The amount is the order total stored in OUR database. Two simultaneous calls may create two Razorpay orders:
 * harmless (only one gets paid; a second payment would be flagged for refund).
 */
export async function startRazorpayPayment(orderId: string): Promise<RazorpayCheckoutPayload> {
  const db = adminClient();
  const { data: order, error } = await db
    .from('orders')
    .select('id, order_number, order_status, payment_status, payment_method, total_minor')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw fromDbError(error);
  if (!order) throw new AppError('NOT_FOUND');
  if (order.payment_method !== 'online' || order.order_status !== 'pending_payment' || order.payment_status === 'paid') {
    throw new AppError('VALIDATION_FAILED', 'This order cannot be paid online.');
  }
  const total = Number(order.total_minor);
  const keyId = requireEnv('RAZORPAY_KEY_ID');

  const open = await db
    .from('payments')
    .select('id, status, amount_minor, provider_order_id')
    .eq('order_id', orderId)
    .eq('provider', 'razorpay')
    .in('status', ['created', 'pending'])
    .order('created_at', { ascending: false })
    .limit(1);
  if (open.error) throw fromDbError(open.error);
  const reuse = open.data?.[0];
  if (reuse && reuse.provider_order_id && Number(reuse.amount_minor) === total) {
    return { key_id: keyId, provider_order_id: reuse.provider_order_id, amount_minor: total, currency: 'INR', order_number: order.order_number };
  }

  const rzp = await createRazorpayOrder(total, order.order_number, { order_id: order.id, order_number: order.order_number });
  const ins = await db.from('payments').insert({
    order_id: orderId,
    provider: 'razorpay',
    status: 'created',
    amount_minor: total,
    currency: 'INR',
    provider_order_id: rzp.id,
  });
  if (ins.error) throw fromDbError(ins.error);
  const upd = await db.from('orders').update({ payment_status: 'pending' }).eq('id', orderId).in('payment_status', ['unpaid', 'failed']);
  if (upd.error) throw fromDbError(upd.error);

  return { key_id: keyId, provider_order_id: rzp.id, amount_minor: total, currency: 'INR', order_number: order.order_number };
}

// ---------------------------------------------------------------------------
// flag an order for staff (stays visible in admin "Needs attention")
// ---------------------------------------------------------------------------
export async function flagAttention(orderId: string, reason: string): Promise<void> {
  const db = adminClient();
  const cur = await db.from('orders').select('attention_reason').eq('id', orderId).maybeSingle();
  if (cur.error) throw fromDbError(cur.error);
  const existing = (cur.data?.attention_reason as string | null) || '';
  if (existing.includes(reason)) {
    await db.from('orders').update({ requires_attention: true }).eq('id', orderId);
    return;
  }
  const merged = (existing ? `${existing}; ${reason}` : reason).slice(0, 500);
  const upd = await db.from('orders').update({ requires_attention: true, attention_reason: merged }).eq('id', orderId);
  if (upd.error) throw fromDbError(upd.error);
}

// ---------------------------------------------------------------------------
// make the ORDER confirmed after a verified payment
// ---------------------------------------------------------------------------
async function confirmOrder(orderId: string, source: PaymentSource): Promise<{ order_status: string; changed: boolean; needs_attention: boolean }> {
  const db = adminClient();
  const { data: order, error } = await db.from('orders').select('order_status').eq('id', orderId).maybeSingle();
  if (error) throw fromDbError(error);
  if (!order) throw new AppError('NOT_FOUND');
  const status = order.order_status as string;

  if (status === 'pending_payment') {
    const transition = () =>
      db.rpc('transition_order', { p_order_id: orderId, p_to_status: 'confirmed', p_reason: null, p_actor_id: null, p_actor_type: source === 'webhook' ? 'webhook' : 'system' });
    let res = await transition();
    if (res.error) {
      const err = fromDbError(res.error);
      // The hold ran out before the payment arrived: try to hold the stock again (D10), then confirm.
      if (err.code === 'OUT_OF_STOCK' && err.details?.reason === 'reservation_expired') {
        const re = await db.rpc('reserve_stock', { p_order_id: orderId });
        if (re.error) {
          await flagAttention(orderId, 'paid_but_stock_unavailable: refund or fulfil later');
          return { order_status: status, changed: false, needs_attention: true };
        }
        res = await transition();
        if (res.error) throw fromDbError(res.error);
      } else {
        throw err;
      }
    }
    return { order_status: 'confirmed', changed: Boolean(res.data?.changed), needs_attention: false };
  }

  if (status === 'expired' || status === 'cancelled') {
    // No allowed move from these states (PART 3.3). Money is in, so staff must decide: refund or reinstate.
    await flagAttention(orderId, `paid_after_${status}: refund or reinstate`);
    return { order_status: status, changed: false, needs_attention: true };
  }
  // confirmed, processing, packed, shipped, delivered: nothing to do.
  return { order_status: status, changed: false, needs_attention: false };
}

// ---------------------------------------------------------------------------
// a verified, captured payment
// ---------------------------------------------------------------------------
export type CaptureInput = {
  providerOrderId: string;
  providerPaymentId: string;
  amountMinor: number;
  currency: string;
  method: string | null;
  source: PaymentSource;
};
export type CaptureResult = {
  order_id: string;
  order_status: string;
  payment_status: 'paid';
  already_confirmed: boolean;
  needs_attention: boolean;
};

/**
 * Call ONLY after the signature was verified (checkout signature, or webhook signature) and Razorpay
 * reported the payment as captured. Safe to call again for the same payment.
 */
export async function confirmCapturedPayment(input: CaptureInput): Promise<CaptureResult> {
  const db = adminClient();
  const found = await db
    .from('payments')
    .select('id, order_id, status, amount_minor, provider_payment_id')
    .eq('provider', 'razorpay')
    .eq('provider_order_id', input.providerOrderId)
    .maybeSingle();
  if (found.error) throw fromDbError(found.error);
  if (!found.data) throw new AppError('NOT_FOUND');
  const row = found.data as PaymentRow;

  if (Number(row.amount_minor) !== input.amountMinor || input.currency !== 'INR') {
    await flagAttention(row.order_id, 'payment_amount_mismatch: do not fulfil until checked');
    throw new AppError('PAYMENT_FAILED', 'The payment amount does not match the order.');
  }

  if (row.status === 'paid' && row.provider_payment_id && row.provider_payment_id !== input.providerPaymentId) {
    // A second, different payment for an order that is already paid: customer was charged twice.
    await flagAttention(row.order_id, `duplicate_payment ${input.providerPaymentId}: refund needed`);
    const order = await confirmOrder(row.order_id, input.source);
    return { order_id: row.order_id, order_status: order.order_status, payment_status: 'paid', already_confirmed: true, needs_attention: true };
  }

  let firstTime = false;
  if (row.status !== 'paid') {
    const now = new Date().toISOString();
    const upd = await db
      .from('payments')
      .update({
        status: 'paid',
        provider_payment_id: input.providerPaymentId,
        method: input.method,
        paid_at: now,
        signature_verified_at: now,
        failure_code: null,
        failure_reason: null,
      })
      .eq('id', row.id)
      .neq('status', 'paid')
      .select('id');
    if (upd.error) throw fromDbError(upd.error);
    firstTime = (upd.data?.length || 0) > 0;
  }

  const ord = await db.from('orders').update({ payment_status: 'paid' }).eq('id', row.order_id).neq('payment_status', 'paid');
  if (ord.error) throw fromDbError(ord.error);

  const order = await confirmOrder(row.order_id, input.source);

  if (firstTime) {
    try {
      await runAfterPaid({ orderId: row.order_id, source: input.source, needsAttention: order.needs_attention });
    } catch (err) {
      logError('after-paid', 'runAfterPaid', err); // the payment stays confirmed even if a follow-up step fails
    }
  }
  return {
    order_id: row.order_id,
    order_status: order.order_status,
    payment_status: 'paid',
    already_confirmed: !firstTime,
    needs_attention: order.needs_attention,
  };
}

// ---------------------------------------------------------------------------
// a failed payment attempt
// ---------------------------------------------------------------------------
/** The order stays pending_payment until it expires; the cart is kept; the customer can retry (start-payment). */
export async function markPaymentFailed(input: {
  providerOrderId: string;
  providerPaymentId?: string | null;
  code?: string | null;
  reason?: string | null;
}): Promise<{ found: boolean; order_id?: string }> {
  const db = adminClient();
  const found = await db
    .from('payments')
    .select('id, order_id, status, provider_payment_id')
    .eq('provider', 'razorpay')
    .eq('provider_order_id', input.providerOrderId)
    .maybeSingle();
  if (found.error) throw fromDbError(found.error);
  if (!found.data) return { found: false };
  const row = found.data as PaymentRow;
  if (row.status === 'paid') return { found: true, order_id: row.order_id }; // never downgrade a paid payment

  const patch: Record<string, unknown> = {
    status: 'failed',
    failure_code: (input.code || '').slice(0, 60) || null,
    failure_reason: (input.reason || '').slice(0, 200) || null,
  };
  if (input.providerPaymentId && !row.provider_payment_id) patch.provider_payment_id = input.providerPaymentId;
  const upd = await db.from('payments').update(patch).eq('id', row.id).neq('status', 'paid');
  if (upd.error) throw fromDbError(upd.error);
  const ord = await db.from('orders').update({ payment_status: 'failed' }).eq('id', row.order_id).in('payment_status', ['unpaid', 'pending']);
  if (ord.error) throw fromDbError(ord.error);
  return { found: true, order_id: row.order_id };
}

// END OF FILE
