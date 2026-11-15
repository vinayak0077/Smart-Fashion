-- Smart Fashion | Phase 1 step 3 part B | 005 transition_order (PART 3.3)
-- THE ONLY way orders.order_status changes. Checks the allowed-transition table (order_status_transitions), requires a reason
-- where the table says so, writes order_events, and runs the side effects that belong to each move, all in ONE transaction:
--   -> confirmed  : stock reserved becomes SOLD (convert_stock); coupon use becomes 'redeemed'; confirmed_at set
--   -> packed     : packed_at set
--   -> shipped    : shipped_at set; invoice number assigned (assign_invoice_number)
--   -> delivered  : delivered_at set
--   -> cancelled  : cancelled_at/reason set; unpaid-stage orders release the reservation; later orders put the sold stock BACK
--                   (on_hand + ledger row); coupon use is freed; a PAID order is flagged requires_attention (refund needed)
--   -> expired    : reservation released as 'expired'; coupon use freed
-- Idempotent: asking for the status the order already has changes nothing and returns changed = false.
-- A CUSTOMER (actor_type 'customer') may only do moves marked customer_allowed, on their own order. A customer asking to cancel a
-- PACKED order (is_request) does not change the status: it records a request and flags the order for staff.
-- SERVER ONLY (EXECUTE for service_role). The Edge Function decides who the actor is; for staff it must first check the permission.
-- Audit: the audit trigger on orders records the change with the actor named here (app.actor_id).
-- Errors: VALIDATION_FAILED (move not allowed / reason missing), FORBIDDEN (customer not allowed), NOT_FOUND.

create or replace function public.transition_order(
  p_order_id   uuid,
  p_to_status  text,
  p_reason     text default null,
  p_actor_id   uuid default null,
  p_actor_type text default 'system'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order   record;
  v_rule    record;
  v_reason  text := nullif(btrim(p_reason), '');
  v_res     record;
  v_visible text;
begin
  if p_actor_type not in ('customer', 'staff', 'system', 'webhook') then
    raise exception 'VALIDATION_FAILED: unknown actor type' using errcode = '22023';
  end if;
  if p_actor_type = 'customer' and p_actor_id is null then
    raise exception 'VALIDATION_FAILED: a customer action needs the customer id' using errcode = '22023';
  end if;
  if v_reason is not null and length(v_reason) > 1000 then
    v_reason := left(v_reason, 1000);
  end if;

  select o.id, o.user_id, o.order_status, o.payment_status into v_order
  from public.orders o where o.id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;

  -- A customer may only touch their own order.
  if p_actor_type = 'customer' and v_order.user_id is distinct from p_actor_id then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;

  -- Idempotent: already there.
  if v_order.order_status = p_to_status then
    return jsonb_build_object('order_id', p_order_id, 'from_status', v_order.order_status, 'to_status', p_to_status,
                              'changed', false, 'requested', false);
  end if;

  select t.requires_reason, t.customer_allowed, t.is_request into v_rule
  from public.order_status_transitions t
  where t.from_status = v_order.order_status and t.to_status = p_to_status;
  if not found then
    raise exception 'VALIDATION_FAILED: an order cannot move from % to %', v_order.order_status, p_to_status using errcode = '22023';
  end if;

  if v_rule.requires_reason and v_reason is null then
    raise exception 'VALIDATION_FAILED: a reason is required for this change' using errcode = '22023';
  end if;

  -- Customer rules
  if p_actor_type = 'customer' then
    if v_rule.is_request then
      -- cancellation after packing is only a REQUEST: staff decide
      perform set_config('app.actor_id', p_actor_id::text, true);
      insert into public.order_events (order_id, event_type, from_status, to_status, reason, actor_id, actor_type, visibility)
      values (p_order_id, 'cancellation_requested', v_order.order_status, p_to_status, v_reason, p_actor_id, 'customer', 'customer');
      update public.orders o
         set requires_attention = true, attention_reason = 'Customer asked to cancel after packing'
       where o.id = p_order_id;
      return jsonb_build_object('order_id', p_order_id, 'from_status', v_order.order_status, 'to_status', p_to_status,
                                'changed', false, 'requested', true);
    end if;
    if not v_rule.customer_allowed then
      raise exception 'FORBIDDEN: this change is not available to customers' using errcode = '42501';
    end if;
  end if;

  -- Name the real actor for the audit trigger (this transaction only).
  perform set_config('app.actor_id', coalesce(p_actor_id::text, ''), true);

  -- ---- side effects --------------------------------------------------------
  if p_to_status = 'confirmed' then
    perform public.convert_stock(p_order_id);        -- raises RESERVATION_EXPIRED when nothing is held (caller re-reserves, D10)
    update public.coupon_redemptions cr set status = 'redeemed', redeemed_at = now()
     where cr.order_id = p_order_id and cr.status = 'pending';
    update public.orders o set order_status = 'confirmed', confirmed_at = now() where o.id = p_order_id;

  elsif p_to_status = 'processing' then
    update public.orders o set order_status = 'processing' where o.id = p_order_id;

  elsif p_to_status = 'packed' then
    update public.orders o set order_status = 'packed', packed_at = now() where o.id = p_order_id;

  elsif p_to_status = 'shipped' then
    update public.orders o set order_status = 'shipped', shipped_at = now() where o.id = p_order_id;
    perform public.assign_invoice_number(p_order_id);

  elsif p_to_status = 'delivered' then
    update public.orders o set order_status = 'delivered', delivered_at = now() where o.id = p_order_id;

  elsif p_to_status = 'cancelled' then
    if v_order.order_status in ('pending_payment', 'awaiting_confirmation') then
      perform public.release_stock(p_order_id, 'released');
    else
      -- stock was already sold: put it back, once (the order can never be cancelled twice)
      for v_res in
        select r.variant_id, r.quantity, r.is_demo
        from public.stock_reservations r
        where r.order_id = p_order_id and r.status = 'converted'
        order by r.variant_id
      loop
        update public.inventory i set on_hand = i.on_hand + v_res.quantity where i.variant_id = v_res.variant_id;
        insert into public.inventory_movements (variant_id, delta, reason, reference_type, reference_id, note, actor_id, is_demo)
        values (v_res.variant_id, v_res.quantity, 'adjustment', 'order_cancelled', p_order_id, 'order cancelled: stock put back',
                p_actor_id, v_res.is_demo);
      end loop;
    end if;
    update public.coupon_redemptions cr set status = 'released', released_at = now()
     where cr.order_id = p_order_id and cr.status in ('pending', 'redeemed');
    update public.orders o
       set order_status = 'cancelled', cancelled_at = now(), cancellation_reason = v_reason,
           requires_attention = case when v_order.payment_status in ('paid', 'partially_refunded') then true else o.requires_attention end,
           attention_reason = case when v_order.payment_status in ('paid', 'partially_refunded')
                                   then 'Paid order cancelled: refund needed' else o.attention_reason end
     where o.id = p_order_id;

  elsif p_to_status = 'expired' then
    perform public.release_stock(p_order_id, 'expired');
    update public.coupon_redemptions cr set status = 'released', released_at = now()
     where cr.order_id = p_order_id and cr.status = 'pending';
    update public.orders o set order_status = 'expired' where o.id = p_order_id;

  else
    -- pending_payment / awaiting_confirmation are start states only; the table has no rows that lead to them
    raise exception 'VALIDATION_FAILED: unsupported target status' using errcode = '22023';
  end if;

  -- ---- history -------------------------------------------------------------
  -- The customer-visible event never carries a staff member's reason.
  v_visible := 'customer';
  insert into public.order_events (order_id, event_type, from_status, to_status, reason, actor_id, actor_type, visibility)
  values (p_order_id, 'status_changed', v_order.order_status, p_to_status,
          case when p_actor_type = 'staff' then null else v_reason end, p_actor_id, p_actor_type, v_visible);
  if p_actor_type = 'staff' and v_reason is not null then
    insert into public.order_events (order_id, event_type, from_status, to_status, reason, actor_id, actor_type, visibility)
    values (p_order_id, 'status_reason', v_order.order_status, p_to_status, v_reason, p_actor_id, 'staff', 'staff');
  end if;

  return jsonb_build_object('order_id', p_order_id, 'from_status', v_order.order_status, 'to_status', p_to_status,
                            'changed', true, 'requested', false);
end;
$$;

revoke all on function public.transition_order(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.transition_order(uuid, text, text, uuid, text) to service_role;

-- END OF FILE
