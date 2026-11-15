-- Smart Fashion | Phase 1 step 4 | refund bookkeeping functions (used by the create-refund Edge Function)
-- refund_prepare: checks the payment, works out what can still be refunded, writes the refunds row (status 'processing'). Safe to repeat with the same key.
-- refund_finish : records the outcome (processed / still processing / failed), updates orders.payment_status and the linked return request.
-- Both run as one transaction and are callable by the server only (service_role). The Edge Function checks the staff permission refunds.manage first.
-- Error messages start with a code (VALIDATION_FAILED: ..., NOT_FOUND: ...) so _shared/errors.ts can pass the plain sentence on.

create or replace function public.refund_prepare(
  p_actor             uuid,
  p_order_id          uuid,
  p_payment_id        uuid,     -- null = the order's latest paid online payment
  p_return_request_id uuid,     -- null = not linked to a return
  p_amount_minor      bigint,   -- null = everything still refundable on the payment
  p_reason            text,
  p_idempotency_key   uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order     public.orders%rowtype;
  v_existing  public.refunds%rowtype;
  v_pay       public.payments%rowtype;
  v_taken     bigint;
  v_left      bigint;
  v_amount    bigint;
  v_id        uuid;
  v_provider_payment text;
begin
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);

  -- Lock the order first: two staff members cannot refund the same order at the same moment.
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: That order was not found.';
  end if;

  -- Same key again: return what we already have (never a second refund).
  select * into v_existing from public.refunds where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.order_id <> p_order_id then
      raise exception 'VALIDATION_FAILED: This request key was already used for another order.';
    end if;
    if v_existing.status = 'failed' then
      raise exception 'VALIDATION_FAILED: This refund failed earlier. Please start a new refund.';
    end if;
    if p_amount_minor is not null and p_amount_minor <> v_existing.amount_minor then
      raise exception 'VALIDATION_FAILED: This request key was already used with a different amount.';
    end if;
    select provider_payment_id into v_provider_payment from public.payments where id = v_existing.payment_id;
    return jsonb_build_object(
      'refund_id', v_existing.id,
      'status', v_existing.status,
      'amount_minor', v_existing.amount_minor,
      'provider_refund_id', v_existing.provider_refund_id,
      'provider_payment_id', v_provider_payment,
      'replay', true);
  end if;

  -- The payment to refund.
  if p_payment_id is null then
    select * into v_pay from public.payments
     where order_id = p_order_id and provider = 'razorpay' and status = 'paid'
     order by paid_at desc nulls last
     limit 1
     for update;
  else
    select * into v_pay from public.payments
     where id = p_payment_id and order_id = p_order_id
     for update;
  end if;
  if not found then
    raise exception 'NOT_FOUND: No paid online payment was found for this order.';
  end if;
  if v_pay.provider <> 'razorpay' or v_pay.status <> 'paid' or v_pay.provider_payment_id is null then
    raise exception 'VALIDATION_FAILED: Only a paid online payment can be refunded here.';
  end if;

  if p_return_request_id is not null then
    perform 1 from public.return_requests where id = p_return_request_id and order_id = p_order_id;
    if not found then
      raise exception 'VALIDATION_FAILED: That return does not belong to this order.';
    end if;
  end if;

  -- What is still refundable on this payment (refunds that are waiting, running or done all count).
  select coalesce(sum(amount_minor), 0) into v_taken
    from public.refunds
   where payment_id = v_pay.id and status in ('pending', 'processing', 'processed');
  v_left := v_pay.amount_minor - v_taken;
  v_amount := coalesce(p_amount_minor, v_left);

  if v_amount <= 0 then
    raise exception 'VALIDATION_FAILED: Nothing is left to refund on this payment.';
  end if;
  if v_amount < 100 then
    raise exception 'VALIDATION_FAILED: The smallest refund is 1 rupee.';
  end if;
  if v_amount > v_left then
    raise exception 'VALIDATION_FAILED: The refund is more than the amount still refundable.';
  end if;

  insert into public.refunds (order_id, payment_id, return_request_id, amount_minor, status, reason, initiated_by, idempotency_key)
  values (p_order_id, v_pay.id, p_return_request_id, v_amount, 'processing', left(nullif(btrim(p_reason), ''), 300), p_actor, p_idempotency_key)
  returning id into v_id;

  insert into public.order_events (order_id, event_type, reason, actor_id, actor_type, visibility, metadata)
  values (p_order_id, 'refund_started', left(p_reason, 300), p_actor, 'staff', 'staff',
          jsonb_build_object('refund_id', v_id, 'amount_minor', v_amount));

  return jsonb_build_object(
    'refund_id', v_id,
    'status', 'processing',
    'amount_minor', v_amount,
    'provider_refund_id', null,
    'provider_payment_id', v_pay.provider_payment_id,
    'replay', false);
end;
$$;

create or replace function public.refund_finish(
  p_actor              uuid,    -- null when a webhook finishes it later
  p_refund_id          uuid,
  p_outcome            text,    -- 'processed' | 'processing' | 'failed'
  p_provider_refund_id text,
  p_failure_reason     text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ref     public.refunds%rowtype;
  v_order   public.orders%rowtype;
  v_paid    bigint;
  v_refd    bigint;
  v_net     bigint;
  v_new_ps  text;
  v_changed boolean := false;
  v_actor_type text := case when p_actor is null then 'system' else 'staff' end;
begin
  if p_outcome not in ('processed', 'processing', 'failed') then
    raise exception 'VALIDATION_FAILED: Unknown refund outcome.';
  end if;
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);

  -- Same lock order as refund_prepare: order first, then refund.
  select o.* into v_order
    from public.orders o join public.refunds r on r.order_id = o.id
   where r.id = p_refund_id
   for update of o;
  if not found then
    raise exception 'NOT_FOUND: That refund was not found.';
  end if;
  select * into v_ref from public.refunds where id = p_refund_id for update;

  -- Already finished: nothing to change (safe to call twice).
  if v_ref.status in ('processed', 'failed') then
    return jsonb_build_object('refund_id', v_ref.id, 'status', v_ref.status, 'amount_minor', v_ref.amount_minor,
      'provider_refund_id', v_ref.provider_refund_id, 'order_payment_status', v_order.payment_status, 'changed', false);
  end if;

  if p_outcome = 'processing' then
    update public.refunds
       set provider_refund_id = coalesce(provider_refund_id, p_provider_refund_id)
     where id = p_refund_id;
    v_changed := p_provider_refund_id is not null and v_ref.provider_refund_id is null;

  elsif p_outcome = 'failed' then
    update public.refunds
       set status = 'failed',
           provider_refund_id = coalesce(provider_refund_id, p_provider_refund_id),
           failure_reason = left(coalesce(nullif(btrim(p_failure_reason), ''), 'The refund failed.'), 200)
     where id = p_refund_id;
    v_changed := true;
    update public.orders
       set requires_attention = true,
           attention_reason = left(case when coalesce(attention_reason, '') like '%refund_failed%' then attention_reason
                                        else concat_ws('; ', nullif(attention_reason, ''), 'refund_failed: check and retry') end, 500)
     where id = v_order.id;
    insert into public.order_events (order_id, event_type, reason, actor_id, actor_type, visibility, metadata)
    values (v_order.id, 'refund_failed', left(p_failure_reason, 200), p_actor, v_actor_type, 'staff',
            jsonb_build_object('refund_id', p_refund_id, 'amount_minor', v_ref.amount_minor));

  else -- processed
    update public.refunds
       set status = 'processed',
           processed_at = now(),
           provider_refund_id = coalesce(provider_refund_id, p_provider_refund_id),
           failure_reason = null
     where id = p_refund_id;
    v_changed := true;

    -- Order payment status from the money actually paid and actually refunded.
    select coalesce(sum(amount_minor), 0) into v_paid from public.payments where order_id = v_order.id and status = 'paid';
    select coalesce(sum(amount_minor), 0) into v_refd from public.refunds  where order_id = v_order.id and status = 'processed';
    v_net := v_paid - v_refd;
    v_new_ps := case
      when v_net <= 0 then 'refunded'
      when v_refd > 0 and v_net < v_order.total_minor then 'partially_refunded'
      else null                       -- only a duplicate payment was refunded: the order itself is still fully paid
    end;
    if v_new_ps is not null and v_order.payment_status in ('paid', 'partially_refunded') and v_order.payment_status <> v_new_ps then
      update public.orders set payment_status = v_new_ps where id = v_order.id;
      v_order.payment_status := v_new_ps;
    end if;

    if v_ref.return_request_id is not null then
      update public.return_requests set status = 'refunded'
       where id = v_ref.return_request_id and status = 'refund_processing';
    end if;

    insert into public.order_events (order_id, event_type, actor_id, actor_type, visibility, metadata)
    values (v_order.id, 'refund_processed', p_actor, v_actor_type, 'customer',
            jsonb_build_object('refund_id', p_refund_id, 'amount_minor', v_ref.amount_minor));
  end if;

  return jsonb_build_object(
    'refund_id', p_refund_id,
    'status', case p_outcome when 'processing' then 'processing' else p_outcome end,
    'amount_minor', v_ref.amount_minor,
    'provider_refund_id', coalesce(v_ref.provider_refund_id, p_provider_refund_id),
    'order_payment_status', v_order.payment_status,
    'changed', v_changed);
end;
$$;

revoke all on function public.refund_prepare(uuid, uuid, uuid, uuid, bigint, text, uuid) from public, anon, authenticated;
revoke all on function public.refund_finish(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.refund_prepare(uuid, uuid, uuid, uuid, bigint, text, uuid) to service_role;
grant execute on function public.refund_finish(uuid, uuid, text, text, text) to service_role;

-- END OF FILE
