// create-refund: staff refund a paid ONLINE payment through Razorpay. Needs the permission refunds.manage (and the second factor, checked by has_permission).
// The money rules live in the database functions refund_prepare / refund_finish (migration 002900), which run as one transaction each:
// the refund can never be larger than what is still refundable on the payment, and the same idempotency_key never refunds twice.
//
// Input (JSON):
//   { order_id, reason, idempotency_key,           idempotency_key: a new uuid made by the admin page for each refund click
//     payment_id?,          default: the order's latest paid online payment
//     amount_minor?,        whole paise; default: everything still refundable
//     return_request_id? }  links the refund to a return (moves a "refund_processing" return to "refunded")
// Output: { result: { refund_id, status, amount_minor, provider_refund_id, order_payment_status, replay } }
//   status 'processed'  = Razorpay says the refund is done.
//   status 'processing' = Razorpay accepted it and is still sending the money.
//
// If the network fails while asking Razorpay, the refund stays 'processing' with no Razorpay id. Sending the SAME request again
// (same idempotency_key) asks Razorpay again with the same idempotency header, so the customer is never refunded twice.
// NOT built yet: updating a 'processing' refund when Razorpay later reports it processed or failed (the webhook ignores refund events). See DECISIONS_LOG.

import { handle, readJson } from '../_shared/http.ts';
import { requirePermission } from '../_shared/auth.ts';
import { adminClient } from '../_shared/clients.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { AppError, fromDbError, toAppError, logError } from '../_shared/errors.ts';
import { parseOptionalMinor, parseText, parseUuid } from '../_shared/validate.ts';
import { createRazorpayRefund } from '../_shared/razorpay.ts';
import { flagAttention } from '../_shared/payments.ts';

type Prepared = {
  refund_id: string;
  status: string;
  amount_minor: number;
  provider_refund_id: string | null;
  provider_payment_id: string;
  replay: boolean;
};
type Finished = {
  refund_id: string;
  status: string;
  amount_minor: number;
  provider_refund_id: string | null;
  order_payment_status: string;
  changed: boolean;
};

function optionalUuid(value: unknown, field: string): string | null {
  return value === undefined || value === null || value === '' ? null : parseUuid(value, field);
}

async function finish(actorId: string, refundId: string, outcome: 'processed' | 'processing' | 'failed', providerRefundId: string | null, failure: string | null): Promise<Finished> {
  const res = await adminClient().rpc('refund_finish', {
    p_actor: actorId,
    p_refund_id: refundId,
    p_outcome: outcome,
    p_provider_refund_id: providerRefundId,
    p_failure_reason: failure,
  });
  if (res.error) throw fromDbError(res.error);
  return res.data as Finished;
}

/** Queues the "refund processed" email. Never blocks or fails the refund; the outbox worker (send-email) sends it later. */
async function queueRefundEmail(orderId: string, refundId: string, amountMinor: number, requestId: string): Promise<void> {
  try {
    const db = adminClient();
    const { data: order, error } = await db.from('orders').select('order_number, contact_email, user_id').eq('id', orderId).maybeSingle();
    if (error || !order) throw error || new Error('order not found');
    const ins = await db.from('email_outbox').insert({
      template: 'refund_processed',
      to_email: order.contact_email,
      to_user_id: order.user_id,
      related_order_id: orderId,
      payload: { order_number: order.order_number, amount_minor: amountMinor },
      dedupe_key: `refund_processed:${refundId}`,
    });
    // 23505 = the same email was already queued: fine.
    if (ins.error && ins.error.code !== '23505') throw ins.error;
  } catch (err) {
    logError(requestId, 'create-refund.queueRefundEmail', err);
  }
}

Deno.serve(
  handle(async ({ req, requestId }) => {
    const actor = await requirePermission(req, 'refunds.manage');
    await enforceRateLimit('refund', [actor.id], 20, 600);

    const body = await readJson(req);
    const orderId = parseUuid(body.order_id, 'order_id');
    const paymentId = optionalUuid(body.payment_id, 'payment_id');
    const returnId = optionalUuid(body.return_request_id, 'return_request_id');
    const amount = parseOptionalMinor(body.amount_minor, 'amount_minor');
    const reason = parseText(body.reason, 'reason', { max: 300 }) as string;
    const key = parseUuid(body.idempotency_key, 'idempotency_key');

    const prep = await adminClient().rpc('refund_prepare', {
      p_actor: actor.id,
      p_order_id: orderId,
      p_payment_id: paymentId,
      p_return_request_id: returnId,
      p_amount_minor: amount,
      p_reason: reason,
      p_idempotency_key: key,
    });
    if (prep.error) throw fromDbError(prep.error);
    const p = prep.data as Prepared;
    const orderPaymentStatus = async (): Promise<string | null> => {
      const o = await adminClient().from('orders').select('payment_status').eq('id', orderId).maybeSingle();
      return (o.data?.payment_status as string | undefined) ?? null;
    };

    // Already finished, or already accepted by Razorpay: report it. (Razorpay is asked again only when it never answered.)
    if (p.replay && (p.status === 'processed' || p.provider_refund_id)) {
      return {
        result: {
          refund_id: p.refund_id,
          status: p.status,
          amount_minor: p.amount_minor,
          provider_refund_id: p.provider_refund_id,
          order_payment_status: await orderPaymentStatus(),
          replay: true,
        },
      };
    }

    let rz;
    try {
      rz = await createRazorpayRefund(p.provider_payment_id, p.amount_minor, p.refund_id, key, { order_id: orderId, refund_id: p.refund_id });
    } catch (thrown) {
      const err = toAppError(thrown);
      // A network problem means we do NOT know the outcome: leave it 'processing' and let the same request be sent again.
      if (err.code === 'NETWORK') throw err;
      await finish(actor.id, p.refund_id, 'failed', null, 'Razorpay did not accept the refund.');
      throw err;
    }

    if (rz.amount !== p.amount_minor) {
      await finish(actor.id, p.refund_id, 'processing', rz.id, null);
      await flagAttention(orderId, 'refund_amount_mismatch: check the refund in Razorpay');
      throw new AppError('PAYMENT_FAILED', 'Razorpay reported a different refund amount. The order is flagged for checking.');
    }

    const outcome = rz.status === 'processed' ? 'processed' : rz.status === 'failed' ? 'failed' : 'processing';
    const done = await finish(actor.id, p.refund_id, outcome, rz.id, outcome === 'failed' ? 'Razorpay reported the refund as failed.' : null);

    if (outcome === 'processed' && done.changed) await queueRefundEmail(orderId, p.refund_id, p.amount_minor, requestId);
    if (outcome === 'failed') throw new AppError('PAYMENT_FAILED', 'The refund failed at Razorpay. The order is flagged; you can start a new refund.');

    return {
      result: {
        refund_id: done.refund_id,
        status: done.status,
        amount_minor: done.amount_minor,
        provider_refund_id: done.provider_refund_id,
        order_payment_status: done.order_payment_status,
        replay: p.replay,
      },
    };
  }),
);

// END OF FILE
