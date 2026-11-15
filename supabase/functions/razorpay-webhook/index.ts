// razorpay-webhook: Razorpay tells us about payments. Server to server (no CORS, no browser).
//   * The signature of the EXACT raw body is checked first. Unsigned or wrongly signed requests are refused and stored nowhere.
//   * Every signed event is stored in payment_events. UNIQUE (provider, provider_event_id) makes a replay change nothing.
//   * A stored event that failed earlier (processing_status 'received' or 'failed') is processed again when Razorpay retries it.
//   * Temporary problems answer with an error status so Razorpay retries; permanent ones answer 200 and are noted in the inbox.
// Handled: payment.captured, order.paid (confirm the payment), payment.failed (record the failure). Everything else is stored as 'ignored'.
// Refund events are ignored until create-refund exists (file 029, waiting for the refunds table).

import { handle, readRawBody } from '../_shared/http.ts';
import { adminClient } from '../_shared/clients.ts';
import { sha256Hex } from '../_shared/crypto.ts';
import { verifyWebhookSignature } from '../_shared/razorpay.ts';
import { confirmCapturedPayment, markPaymentFailed } from '../_shared/payments.ts';
import { AppError, fromDbError, logError, toAppError } from '../_shared/errors.ts';

type PaymentEntity = {
  id?: unknown;
  order_id?: unknown;
  amount?: unknown;
  currency?: unknown;
  status?: unknown;
  method?: unknown;
  error_code?: unknown;
  error_description?: unknown;
};

function paymentEntity(payload: unknown): PaymentEntity | null {
  const entity = (payload as { payload?: { payment?: { entity?: unknown } } } | null)?.payload?.payment?.entity;
  return entity && typeof entity === 'object' ? (entity as PaymentEntity) : null;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

Deno.serve(
  handle(
    async ({ req, requestId }) => {
      const raw = await readRawBody(req, 262144);
      if (!(await verifyWebhookSignature(raw, req.headers.get('x-razorpay-signature')))) {
        console.warn(JSON.stringify({ level: 'warn', requestId, where: 'razorpay-webhook', message: 'bad or missing signature' }));
        throw new AppError('FORBIDDEN');
      }

      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        throw new AppError('VALIDATION_FAILED', 'The request is not valid JSON.');
      }
      const eventType = text(payload.event);
      if (!eventType || eventType.length > 80) throw new AppError('VALIDATION_FAILED', 'Unknown event.');
      const headerId = req.headers.get('x-razorpay-event-id');
      const eventId = headerId && headerId.length <= 100 ? headerId : `sha256:${await sha256Hex(raw)}`;

      const db = adminClient();

      // 1. Inbox: store the event once.
      let eventRowId: number;
      const ins = await db
        .from('payment_events')
        .insert({ provider: 'razorpay', provider_event_id: eventId, event_type: eventType, payload, signature_valid: true, processing_status: 'received' })
        .select('id')
        .single();
      if (ins.error) {
        if (ins.error.code !== '23505') throw fromDbError(ins.error);
        const existing = await db
          .from('payment_events')
          .select('id, processing_status')
          .eq('provider', 'razorpay')
          .eq('provider_event_id', eventId)
          .single();
        if (existing.error) throw fromDbError(existing.error);
        if (existing.data.processing_status === 'processed' || existing.data.processing_status === 'ignored') {
          return { ok: true, duplicate: true }; // replay: nothing to do
        }
        eventRowId = existing.data.id as number; // earlier attempt did not finish: try again
      } else {
        eventRowId = ins.data.id as number;
      }

      const finish = async (status: 'processed' | 'ignored' | 'failed', note: string | null, orderId?: string) => {
        const patch: Record<string, unknown> = { processing_status: status, processing_note: note, processed_at: new Date().toISOString() };
        if (orderId) patch.order_id = orderId;
        const upd = await db.from('payment_events').update(patch).eq('id', eventRowId);
        if (upd.error) logError(requestId, 'payment_events.update', upd.error);
      };

      // 2. Act on it.
      const entity = paymentEntity(payload);
      try {
        if ((eventType === 'payment.captured' || eventType === 'order.paid') && entity) {
          const providerOrderId = text(entity.order_id);
          const providerPaymentId = text(entity.id);
          if (!providerOrderId || !providerPaymentId || entity.status !== 'captured' || typeof entity.amount !== 'number') {
            await finish('ignored', 'payment not captured or incomplete');
            return { ok: true };
          }
          const done = await confirmCapturedPayment({
            providerOrderId,
            providerPaymentId,
            amountMinor: entity.amount,
            currency: String(entity.currency || ''),
            method: text(entity.method),
            source: 'webhook',
          });
          await finish('processed', done.needs_attention ? 'confirmed; order flagged for staff' : null, done.order_id);
          return { ok: true };
        }

        if (eventType === 'payment.failed' && entity) {
          const providerOrderId = text(entity.order_id);
          if (!providerOrderId) {
            await finish('ignored', 'no order id');
            return { ok: true };
          }
          const res = await markPaymentFailed({
            providerOrderId,
            providerPaymentId: text(entity.id),
            code: text(entity.error_code),
            reason: text(entity.error_description),
          });
          await finish(res.found ? 'processed' : 'ignored', res.found ? null : 'unknown razorpay order', res.order_id);
          return { ok: true };
        }

        await finish('ignored', 'event type not handled');
        return { ok: true };
      } catch (thrown) {
        const err = toAppError(thrown);
        if (err.code === 'NOT_FOUND') {
          await finish('ignored', 'unknown razorpay order'); // not ours: retrying will not help
          return { ok: true };
        }
        if (err.code === 'PAYMENT_FAILED') {
          await finish('failed', 'amount mismatch or payment refused; order flagged'); // already flagged for staff: do not retry
          return { ok: true };
        }
        await finish('failed', err.code); // temporary: answer with an error so Razorpay retries
        throw err;
      }
    },
    { cors: false },
  ),
);

// END OF FILE
