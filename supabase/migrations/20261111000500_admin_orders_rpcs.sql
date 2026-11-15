-- @path: supabase/migrations/20261111000500_admin_orders_rpcs.sql
-- Smart Fashion | Phase 8-D | admin orders functions (PLAN_P8-D 005)
-- Every function checks the permission itself (has_permission also needs the verified second factor, aal2).
--   admin_orders_list(p_query jsonb)                       orders.view   -> { total, counts, rows }  (13 filters of PART 3.3)
--   admin_order_get(p_order_id uuid)                       orders.view   -> { order, items, events, payments, refunds, returns }
--   admin_order_mark_viewed(p_order_id uuid)               orders.view   -> { order_id, first_viewed_at }  (clears "new")
--   admin_order_change_status(id, to_status, reason)       orders.manage -> calls transition_order (the ONLY way a status changes)
--   admin_order_set_tracking(id, carrier, number, url)     orders.manage -> packed / shipped / delivered orders only
--   admin_order_add_note(id, note)                         orders.manage -> staff-only order event
-- Rules kept here: staff can never mark an order paid (no function touches payment_status); staff cannot confirm an order that
-- is still waiting for payment, and cannot expire an order (the verified payment / the expiry job does that).
-- Staff reasons stay in staff-visibility events; customers never see them (transition_order and this file).
-- Errors: FORBIDDEN, NOT_FOUND, VALIDATION_FAILED (same "CODE: text" style as transition_order).
-- Safe to re-run (create or replace).

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_orders_list(p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q      jsonb := coalesce(p_query, '{}'::jsonb);
  v_search text  := left(btrim(coalesce(v_q->>'search', '')), 80);
  v_pat    text;
  v_filter text  := coalesce(v_q->>'filter', 'all');
  v_sort   text  := coalesce(v_q->>'sort', 'placed_at');
  v_dir    text  := case when v_q->>'direction' = 'asc' then 'asc' else 'desc' end;
  v_page   int   := case when v_q->>'page' ~ '^[0-9]{1,6}$' then greatest((v_q->>'page')::int, 1) else 1 end;
  v_size   int   := case when v_q->>'page_size' ~ '^[0-9]{1,5}$' then least(greatest((v_q->>'page_size')::int, 1), 5000) else 25 end;
  v_result jsonb;
begin
  if not public.has_permission('orders.view') then
    raise exception 'FORBIDDEN: you cannot view orders' using errcode = '42501';
  end if;
  if v_filter not in ('all','new','awaiting_confirmation','processing','packed','shipped','delivered','cancelled',
                      'payment_pending','payment_failed','return_requested','refund_pending','refunded','needs_attention') then
    v_filter := 'all';
  end if;
  if v_sort not in ('placed_at','order_number','customer','total','order_status','payment_status') then
    v_sort := 'placed_at';
  end if;
  v_pat := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  with base as (
    select o.id, o.order_number, o.placed_at, o.customer_name, o.contact_email, o.total_minor, o.order_status,
           o.payment_status, o.payment_method, o.requires_attention,
           (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id)::int as item_count,
           (o.first_viewed_at is null and o.order_status in ('confirmed', 'awaiting_confirmation')) as f_new,
           exists (select 1 from public.return_requests r
                    where r.order_id = o.id and r.status in ('submitted', 'under_review', 'approved', 'item_received')) as f_return,
           exists (select 1 from public.refunds f where f.order_id = o.id and f.status = 'pending') as f_refund
      from public.orders o
     where v_search = ''
        or o.order_number ilike v_pat
        or o.customer_name ilike v_pat
        or o.contact_email ilike v_pat
        or o.contact_phone ilike v_pat
  ),
  matched as (
    select b.* from base b
     where case v_filter
             when 'all' then true
             when 'new' then b.f_new
             when 'awaiting_confirmation' then b.order_status = 'awaiting_confirmation'
             when 'processing' then b.order_status = 'processing'
             when 'packed' then b.order_status = 'packed'
             when 'shipped' then b.order_status = 'shipped'
             when 'delivered' then b.order_status = 'delivered'
             when 'cancelled' then b.order_status = 'cancelled'
             when 'payment_pending' then b.payment_status = 'pending'
             when 'payment_failed' then b.payment_status = 'failed'
             when 'return_requested' then b.f_return
             when 'refund_pending' then b.f_refund
             when 'refunded' then b.payment_status in ('refunded', 'partially_refunded')
             when 'needs_attention' then b.requires_attention
             else true
           end
  ),
  paged as (
    select m.* from matched m
     order by
       case when v_sort = 'order_number'   and v_dir = 'asc'  then m.order_number end asc,
       case when v_sort = 'order_number'   and v_dir = 'desc' then m.order_number end desc,
       case when v_sort = 'customer'       and v_dir = 'asc'  then lower(m.customer_name) end asc,
       case when v_sort = 'customer'       and v_dir = 'desc' then lower(m.customer_name) end desc,
       case when v_sort = 'order_status'   and v_dir = 'asc'  then m.order_status end asc,
       case when v_sort = 'order_status'   and v_dir = 'desc' then m.order_status end desc,
       case when v_sort = 'payment_status' and v_dir = 'asc'  then m.payment_status end asc,
       case when v_sort = 'payment_status' and v_dir = 'desc' then m.payment_status end desc,
       case when v_sort = 'total'          and v_dir = 'asc'  then m.total_minor end asc,
       case when v_sort = 'total'          and v_dir = 'desc' then m.total_minor end desc,
       case when v_sort = 'placed_at'      and v_dir = 'asc'  then m.placed_at end asc,
       case when v_sort = 'placed_at'      and v_dir = 'desc' then m.placed_at end desc,
       m.placed_at desc, m.id
     limit v_size offset (v_page - 1) * v_size
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'counts', (select jsonb_build_object(
                 'all', count(*),
                 'new', count(*) filter (where f_new),
                 'awaiting_confirmation', count(*) filter (where order_status = 'awaiting_confirmation'),
                 'processing', count(*) filter (where order_status = 'processing'),
                 'packed', count(*) filter (where order_status = 'packed'),
                 'shipped', count(*) filter (where order_status = 'shipped'),
                 'delivered', count(*) filter (where order_status = 'delivered'),
                 'cancelled', count(*) filter (where order_status = 'cancelled'),
                 'payment_pending', count(*) filter (where payment_status = 'pending'),
                 'payment_failed', count(*) filter (where payment_status = 'failed'),
                 'return_requested', count(*) filter (where f_return),
                 'refund_pending', count(*) filter (where f_refund),
                 'refunded', count(*) filter (where payment_status in ('refunded', 'partially_refunded')),
                 'needs_attention', count(*) filter (where requires_attention)
               ) from base),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'order_number', p.order_number, 'placed_at', p.placed_at,
                 'customer_name', p.customer_name, 'contact_email', p.contact_email,
                 'item_count', p.item_count, 'total_minor', p.total_minor,
                 'order_status', p.order_status, 'payment_status', p.payment_status, 'payment_method', p.payment_method,
                 'requires_attention', p.requires_attention, 'is_new', p.f_new,
                 'has_open_return', p.f_return, 'has_pending_refund', p.f_refund)
               order by
                 case when v_sort = 'order_number'   and v_dir = 'asc'  then p.order_number end asc,
                 case when v_sort = 'order_number'   and v_dir = 'desc' then p.order_number end desc,
                 case when v_sort = 'customer'       and v_dir = 'asc'  then lower(p.customer_name) end asc,
                 case when v_sort = 'customer'       and v_dir = 'desc' then lower(p.customer_name) end desc,
                 case when v_sort = 'order_status'   and v_dir = 'asc'  then p.order_status end asc,
                 case when v_sort = 'order_status'   and v_dir = 'desc' then p.order_status end desc,
                 case when v_sort = 'payment_status' and v_dir = 'asc'  then p.payment_status end asc,
                 case when v_sort = 'payment_status' and v_dir = 'desc' then p.payment_status end desc,
                 case when v_sort = 'total'          and v_dir = 'asc'  then p.total_minor end asc,
                 case when v_sort = 'total'          and v_dir = 'desc' then p.total_minor end desc,
                 case when v_sort = 'placed_at'      and v_dir = 'asc'  then p.placed_at end asc,
                 case when v_sort = 'placed_at'      and v_dir = 'desc' then p.placed_at end desc,
                 p.placed_at desc, p.id)
               from paged p), '[]'::jsonb))
  into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_order_get(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order jsonb;
begin
  if not public.has_permission('orders.view') then
    raise exception 'FORBIDDEN: you cannot view orders' using errcode = '42501';
  end if;

  -- The hash of the guest link and the idempotency key are never sent to the browser.
  select to_jsonb(o) - 'guest_access_token_hash' - 'idempotency_key' into v_order
    from public.orders o where o.id = p_order_id;
  if v_order is null then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'order', v_order,
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at, i.id)
                         from public.order_items i where i.order_id = p_order_id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
                           'id', e.id, 'event_type', e.event_type, 'from_status', e.from_status, 'to_status', e.to_status,
                           'reason', e.reason, 'actor_id', e.actor_id, 'actor_type', e.actor_type,
                           'visibility', e.visibility, 'metadata', e.metadata, 'created_at', e.created_at)
                         order by e.created_at desc, e.id desc)
                         from public.order_events e where e.order_id = p_order_id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
                           'id', p.id, 'provider', p.provider, 'method', p.method, 'status', p.status,
                           'amount_minor', p.amount_minor, 'paid_at', p.paid_at, 'failure_reason', p.failure_reason,
                           'created_at', p.created_at)
                         order by p.created_at desc, p.id)
                         from public.payments p where p.order_id = p_order_id), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object(
                           'id', f.id, 'amount_minor', f.amount_minor, 'status', f.status, 'reason', f.reason,
                           'processed_at', f.processed_at, 'created_at', f.created_at)
                         order by f.created_at desc, f.id)
                         from public.refunds f where f.order_id = p_order_id), '[]'::jsonb),
    'returns', coalesce((select jsonb_agg(jsonb_build_object(
                           'id', r.id, 'request_type', r.request_type, 'status', r.status, 'reason_code', r.reason_code,
                           'created_at', r.created_at)
                         order by r.created_at desc, r.id)
                         from public.return_requests r where r.order_id = p_order_id), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_order_mark_viewed(p_order_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_viewed timestamptz;
begin
  if not public.has_permission('orders.view') then
    raise exception 'FORBIDDEN: you cannot view orders' using errcode = '42501';
  end if;
  update public.orders o
     set first_viewed_at = coalesce(o.first_viewed_at, now())
   where o.id = p_order_id and o.first_viewed_at is null
  returning o.first_viewed_at into v_viewed;
  if v_viewed is null then
    select o.first_viewed_at into v_viewed from public.orders o where o.id = p_order_id;
    if not found then
      raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
    end if;
  end if;
  return jsonb_build_object('order_id', p_order_id, 'first_viewed_at', v_viewed);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Staff status change. Checks the permission and the staff-only rules, then hands over to transition_order.
create or replace function public.admin_order_change_status(p_order_id uuid, p_to_status text, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order  record;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if not public.has_permission('orders.manage') then
    raise exception 'FORBIDDEN: you cannot change orders' using errcode = '42501';
  end if;
  if p_to_status is null or p_to_status not in ('confirmed','processing','packed','shipped','delivered','cancelled') then
    raise exception 'VALIDATION_FAILED: choose a valid status' using errcode = '22023';
  end if;
  if p_to_status = 'cancelled' and (v_reason is null or length(v_reason) < 5) then
    raise exception 'VALIDATION_FAILED: give a reason of at least 5 characters' using errcode = '22023';
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'VALIDATION_FAILED: the reason can have at most 500 characters' using errcode = '22023';
  end if;

  select o.order_status, o.payment_status, o.payment_method into v_order
    from public.orders o where o.id = p_order_id;
  if not found then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;

  -- Waiting for an online payment: only the verified payment confirms it, so staff may only cancel.
  if v_order.order_status = 'pending_payment' and p_to_status <> 'cancelled' then
    raise exception 'VALIDATION_FAILED: this order is waiting for payment; it can only be cancelled' using errcode = '22023';
  end if;

  return public.transition_order(p_order_id, p_to_status, v_reason, auth.uid(), 'staff');
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_order_set_tracking(p_order_id uuid, p_carrier text, p_number text, p_url text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status  text;
  v_carrier text := btrim(coalesce(p_carrier, ''));
  v_number  text := btrim(coalesce(p_number, ''));
  v_url     text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if not public.has_permission('orders.manage') then
    raise exception 'FORBIDDEN: you cannot change orders' using errcode = '42501';
  end if;
  if length(v_carrier) < 2 or length(v_carrier) > 60 then
    raise exception 'VALIDATION_FAILED: the courier name needs 2 to 60 characters' using errcode = '22023';
  end if;
  if v_number !~ '^[A-Za-z0-9 /-]{3,60}$' then
    raise exception 'VALIDATION_FAILED: the tracking number needs 3 to 60 letters, numbers, spaces, - or /' using errcode = '22023';
  end if;
  if v_url is not null and (v_url !~ '^https://[^ ]+$' or length(v_url) > 500) then
    raise exception 'VALIDATION_FAILED: the tracking link must start with https:// (500 characters at most)' using errcode = '22023';
  end if;

  select o.order_status into v_status from public.orders o where o.id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;
  if v_status not in ('packed', 'shipped', 'delivered') then
    raise exception 'VALIDATION_FAILED: tracking can be added once the order is packed' using errcode = '22023';
  end if;

  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  update public.orders o
     set courier_name = v_carrier, tracking_number = v_number, tracking_url = v_url
   where o.id = p_order_id;
  insert into public.order_events (order_id, event_type, actor_id, actor_type, visibility, metadata)
  values (p_order_id, 'tracking_updated', auth.uid(), 'staff', 'customer',
          jsonb_build_object('courier_name', v_carrier, 'tracking_number', v_number));

  return jsonb_build_object('order_id', p_order_id, 'courier_name', v_carrier, 'tracking_number', v_number, 'tracking_url', v_url);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_order_add_note(p_order_id uuid, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_id   bigint;
begin
  if not public.has_permission('orders.manage') then
    raise exception 'FORBIDDEN: you cannot change orders' using errcode = '42501';
  end if;
  if length(v_note) < 1 or length(v_note) > 1000 then
    raise exception 'VALIDATION_FAILED: the note needs 1 to 1000 characters' using errcode = '22023';
  end if;
  if not exists (select 1 from public.orders o where o.id = p_order_id) then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;
  -- A note is a STAFF-ONLY event: the customer page only reads visibility 'customer'.
  insert into public.order_events (order_id, event_type, reason, actor_id, actor_type, visibility)
  values (p_order_id, 'internal_note', v_note, auth.uid(), 'staff', 'staff')
  returning id into v_id;
  return jsonb_build_object('order_id', p_order_id, 'event_id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function public.admin_orders_list(jsonb) from public, anon;
revoke all on function public.admin_order_get(uuid) from public, anon;
revoke all on function public.admin_order_mark_viewed(uuid) from public, anon;
revoke all on function public.admin_order_change_status(uuid, text, text) from public, anon;
revoke all on function public.admin_order_set_tracking(uuid, text, text, text) from public, anon;
revoke all on function public.admin_order_add_note(uuid, text) from public, anon;
grant execute on function public.admin_orders_list(jsonb) to authenticated;
grant execute on function public.admin_order_get(uuid) to authenticated;
grant execute on function public.admin_order_mark_viewed(uuid) to authenticated;
grant execute on function public.admin_order_change_status(uuid, text, text) to authenticated;
grant execute on function public.admin_order_set_tracking(uuid, text, text, text) to authenticated;
grant execute on function public.admin_order_add_note(uuid, text) to authenticated;

-- END OF FILE
