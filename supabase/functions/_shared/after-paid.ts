// Runs ONCE when an online order's payment is first confirmed (called from payments.ts).
// Steps (each safe to run twice; a failing step never blocks the others):
//   customer_email     -> one 'order_placed' row in email_outbox (dedupe_key stops a second one). The send-email worker sends it later.
//   admin_notification -> one row in notifications for staff with orders.view (warning if the order needs attention).
//   clear_cart         -> removes ONLY the cart lines for the variants in this order (signed-in customers). A Buy Now order
//                         therefore never wipes other things in the cart. Guests have no server cart, so nothing to clear.
// A step that cannot finish throws; it is logged as failed and never reported as done.

import { adminClient } from './clients.ts';

export type AfterPaidInput = { orderId: string; source: 'checkout' | 'webhook'; needsAttention: boolean };
export type AfterPaidStep = { name: string; run: (input: AfterPaidInput) => Promise<void> };

type OrderRow = { id: string; order_number: string; user_id: string | null; contact_email: string; total_minor: number | string };

async function loadOrder(orderId: string): Promise<OrderRow> {
  const { data, error } = await adminClient()
    .from('orders')
    .select('id, order_number, user_id, contact_email, total_minor')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(`order read failed: ${error.message}`);
  if (!data) throw new Error('order not found');
  return data as OrderRow;
}

async function queueOrderEmail(input: AfterPaidInput): Promise<void> {
  const order = await loadOrder(input.orderId);
  const { error } = await adminClient()
    .from('email_outbox')
    .upsert(
      {
        template: 'order_placed',
        to_email: order.contact_email,
        to_user_id: order.user_id,
        related_order_id: order.id,
        payload: { order_number: order.order_number, amount_minor: Number(order.total_minor) },
        dedupe_key: `order_placed:${order.id}`,
      },
      { onConflict: 'dedupe_key', ignoreDuplicates: true },
    );
  if (error) throw new Error(`email queue failed: ${error.message}`);
}

async function notifyAdmin(input: AfterPaidInput): Promise<void> {
  const db = adminClient();
  const order = await loadOrder(input.orderId);
  const type = input.needsAttention ? 'order_paid_attention' : 'order_paid';
  const existing = await db.from('notifications').select('id').eq('order_id', order.id).eq('type', type).limit(1);
  if (existing.error) throw new Error(`notification read failed: ${existing.error.message}`);
  if ((existing.data ?? []).length > 0) return;
  const { error } = await db.from('notifications').insert({
    type,
    title: input.needsAttention ? `Paid order ${order.order_number} needs attention` : `New paid order ${order.order_number}`,
    body: input.needsAttention ? 'Payment was received but the order needs a staff check before it ships.' : null,
    severity: input.needsAttention ? 'warning' : 'info',
    required_permission: 'orders.view',
    order_id: order.id,
    entity_type: 'order',
    entity_id: order.id,
  });
  if (error) throw new Error(`notification insert failed: ${error.message}`);
}

async function clearOrderedFromCart(input: AfterPaidInput): Promise<void> {
  const db = adminClient();
  const order = await loadOrder(input.orderId);
  if (!order.user_id) return; // guest: the cart lives only in the browser
  const cart = await db.from('carts').select('id').eq('user_id', order.user_id).maybeSingle();
  if (cart.error) throw new Error(`cart read failed: ${cart.error.message}`);
  if (!cart.data) return;
  const items = await db.from('order_items').select('variant_id').eq('order_id', order.id);
  if (items.error) throw new Error(`order items read failed: ${items.error.message}`);
  const variantIds = (items.data ?? []).map((r: { variant_id: string | null }) => r.variant_id).filter((v): v is string => typeof v === 'string');
  if (variantIds.length === 0) return;
  const del = await db.from('cart_items').delete().eq('cart_id', cart.data.id).in('variant_id', variantIds);
  if (del.error) throw new Error(`cart clear failed: ${del.error.message}`);
}

/** A failing step never blocks the others. */
export const afterPaidSteps: AfterPaidStep[] = [
  { name: 'customer_email', run: queueOrderEmail },
  { name: 'admin_notification', run: notifyAdmin },
  { name: 'clear_cart', run: clearOrderedFromCart },
];

/** Steps that exist in the design but are not in afterPaidSteps (none now). Kept so the log line shape stays the same. */
export const WAITING_STEPS: string[] = [];

export async function runAfterPaid(input: AfterPaidInput): Promise<{ done: string[]; failed: string[]; waiting: string[] }> {
  const done: string[] = [];
  const failed: string[] = [];
  for (const step of afterPaidSteps) {
    try {
      await step.run(input);
      done.push(step.name);
    } catch (err) {
      failed.push(step.name);
      const message = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message).slice(0, 200) : 'error';
      console.error(JSON.stringify({ level: 'error', where: 'after-paid', step: step.name, orderId: input.orderId, message }));
    }
  }
  const waiting = WAITING_STEPS.filter((name) => !afterPaidSteps.some((s) => s.name === name));
  console.log(JSON.stringify({ level: 'info', where: 'after-paid', orderId: input.orderId, source: input.source, needsAttention: input.needsAttention, done, failed, waiting }));
  return { done, failed, waiting };
}

// END OF FILE
