-- Smart Fashion | Phase 6 | 015 return functions (PLAN_P6 015)
-- create_return_tx : a signed-in customer asks to return items of THEIR OWN delivered order.
--     Eligibility: order is delivered, and now() is within settings_public.return_window_days of delivered_at.
--     Each line: the item belongs to the order, quantity <= bought quantity minus what is already in other live return requests.
--     Safe to call twice with the same idempotency key.
-- return_restock   : credits ONE received return item back to stock, once (on_hand + ledger row 'return_restock').
--     Never credits twice: restocked_at is checked under a row lock AND the unique index
--     inventory_movements_return_restock_once_idx refuses a second ledger row for the same return item.
-- Both are SERVER ONLY (EXECUTE for service_role). For return_restock the Edge Function must first check the staff permission.
-- Cancellation after packing is NOT handled here (transition_order records that request).
-- Errors: VALIDATION_FAILED, NOT_FOUND, SETUP_REQUIRED (return window setting missing).
-- Re-runnable: create or replace.

create or replace function public.create_return_tx(
  p_idempotency_key uuid,
  p_user_id         uuid,
  p_order_id        uuid,
  p_reason_code     text,
  p_reason_text     text,
  p_items           jsonb,
  p_evidence_paths  text[] default '{}'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reason_code text := nullif(btrim(coalesce(p_reason_code, '')), '');
  v_reason_text text := nullif(btrim(coalesce(p_reason_text, '')), '');
  v_paths       text[] := coalesce(p_evidence_paths, '{}');
  v_order       record;
  v_existing    record;
  v_setting     jsonb;
  v_reasons     jsonb;
  v_window      integer;
  v_el          jsonb;
  v_oi          record;
  v_oi_id       uuid;
  v_qty         integer;
  v_already     bigint;
  v_seen        uuid[] := '{}';
  v_return_id   uuid;
  v_path        text;
begin
  if p_idempotency_key is null then
    raise exception 'VALIDATION_FAILED: missing request key' using errcode = '22023';
  end if;
  if p_user_id is null then
    raise exception 'FORBIDDEN: please sign in' using errcode = '42501';
  end if;
  if v_reason_code is null or v_reason_code !~ '^[a-z0-9_]{2,40}$' then
    raise exception 'VALIDATION_FAILED: please choose a reason' using errcode = '22023';
  end if;
  if v_reason_text is not null and length(v_reason_text) > 2000 then
    raise exception 'VALIDATION_FAILED: the description is too long' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then
    raise exception 'VALIDATION_FAILED: choose at least one item' using errcode = '22023';
  end if;
  if coalesce(array_length(v_paths, 1), 0) > 5 then
    raise exception 'VALIDATION_FAILED: at most 5 photos' using errcode = '22023';
  end if;
  foreach v_path in array v_paths loop
    if v_path is null or length(v_path) > 300 or position('..' in v_path) > 0 then
      raise exception 'VALIDATION_FAILED: a photo is not valid' using errcode = '22023';
    end if;
  end loop;

  -- Optional reasons list in settings (open question b): when it exists, the reason must be in it.
  select s.value into v_reasons from public.settings_public s where s.key = 'return_reasons';
  if found and jsonb_typeof(v_reasons) = 'array' and jsonb_array_length(v_reasons) > 0 then
    if not exists (
      select 1 from jsonb_array_elements(v_reasons) e
      where (jsonb_typeof(e) = 'string' and (e #>> '{}') = v_reason_code)
         or (jsonb_typeof(e) = 'object' and (e ->> 'key') = v_reason_code)
    ) then
      raise exception 'VALIDATION_FAILED: this reason is not available' using errcode = '22023';
    end if;
  end if;

  -- Lock the order so two requests for the same order cannot both pass the quantity check.
  select o.id, o.user_id, o.order_status, o.delivered_at into v_order
  from public.orders o where o.id = p_order_id for update;
  if not found or v_order.user_id is distinct from p_user_id then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;

  -- Same key again: return what exists.
  select r.id, r.order_id, r.user_id, r.status into v_existing
  from public.return_requests r where r.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.order_id = p_order_id and v_existing.user_id = p_user_id then
      return jsonb_build_object('return_id', v_existing.id, 'status', v_existing.status, 'created', false);
    end if;
    raise exception 'VALIDATION_FAILED: this request key was already used' using errcode = '22023';
  end if;

  -- Eligibility from the return window setting.
  select s.value into v_setting from public.settings_public s where s.key = 'return_window_days';
  if not found or jsonb_typeof(v_setting) <> 'number' or (v_setting #>> '{}')::numeric < 1 then
    raise exception 'SETUP_REQUIRED: return window is not set' using errcode = '22023';
  end if;
  v_window := (v_setting #>> '{}')::numeric::integer;

  if v_order.order_status <> 'delivered' or v_order.delivered_at is null then
    raise exception 'VALIDATION_FAILED: returns can only be requested after delivery' using errcode = '22023';
  end if;
  if now() > v_order.delivered_at + make_interval(days => v_window) then
    raise exception 'VALIDATION_FAILED: the return period for this order has ended' using errcode = '22023';
  end if;

  -- Check every line before writing anything.
  for v_el in select e from jsonb_array_elements(p_items) e loop
    if jsonb_typeof(v_el) <> 'object'
       or coalesce(v_el ->> 'order_item_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_el ->> 'quantity', '') !~ '^[0-9]{1,3}$' then
      raise exception 'VALIDATION_FAILED: an item line is not valid' using errcode = '22023';
    end if;
    v_oi_id := (v_el ->> 'order_item_id')::uuid;
    v_qty   := (v_el ->> 'quantity')::integer;
    if v_qty < 1 then
      raise exception 'VALIDATION_FAILED: quantity must be at least 1' using errcode = '22023';
    end if;
    if v_oi_id = any (v_seen) then
      raise exception 'VALIDATION_FAILED: an item appears twice' using errcode = '22023';
    end if;
    v_seen := v_seen || v_oi_id;

    select oi.id, oi.quantity into v_oi from public.order_items oi where oi.id = v_oi_id and oi.order_id = p_order_id;
    if not found then
      raise exception 'VALIDATION_FAILED: an item is not part of this order' using errcode = '22023';
    end if;

    -- Quantity already in other live requests (a rejected or closed request without a received item does not count).
    select coalesce(sum(ri.quantity), 0) into v_already
    from public.return_items ri
    join public.return_requests rr on rr.id = ri.return_request_id
    where ri.order_item_id = v_oi_id
      and (rr.status not in ('rejected', 'closed') or ri.received_at is not null);

    if v_qty + v_already > v_oi.quantity then
      raise exception 'VALIDATION_FAILED: you cannot return more than you bought' using errcode = '22023';
    end if;
  end loop;

  insert into public.return_requests (order_id, user_id, request_type, status, reason_code, reason_text, evidence_paths, idempotency_key)
  values (p_order_id, p_user_id, 'return', 'submitted', v_reason_code, v_reason_text, v_paths, p_idempotency_key)
  returning id into v_return_id;

  for v_el in select e from jsonb_array_elements(p_items) e loop
    insert into public.return_items (return_request_id, order_item_id, quantity)
    values (v_return_id, (v_el ->> 'order_item_id')::uuid, (v_el ->> 'quantity')::integer);
  end loop;

  -- History for the customer (no staff text) and a staff notification.
  insert into public.order_events (order_id, event_type, from_status, to_status, actor_id, actor_type, visibility, metadata)
  values (p_order_id, 'return_requested', null, null, p_user_id, 'customer', 'customer',
          jsonb_build_object('return_request_id', v_return_id));

  insert into public.notifications (type, title, body, severity, required_permission, order_id, entity_type, entity_id)
  values ('return_request', 'New return request', null, 'info', 'returns.view', p_order_id, 'return_request', v_return_id::text);

  return jsonb_build_object('return_id', v_return_id, 'status', 'submitted', 'created', true);
end;
$$;

create or replace function public.return_restock(
  p_return_item_id uuid,
  p_actor_id       uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_item    record;
  v_variant uuid;
begin
  if p_return_item_id is null then
    raise exception 'VALIDATION_FAILED: missing return item' using errcode = '22023';
  end if;

  select ri.id, ri.quantity, ri.item_condition, ri.received_at, ri.restocked_at, ri.order_item_id, ri.is_demo into v_item
  from public.return_items ri where ri.id = p_return_item_id for update;
  if not found then
    raise exception 'NOT_FOUND: return item not found' using errcode = 'P0002';
  end if;

  -- Already credited: do nothing (this is what makes a second call harmless).
  if v_item.restocked_at is not null then
    return jsonb_build_object('return_item_id', p_return_item_id, 'restocked', false, 'already', true);
  end if;
  if v_item.received_at is null then
    raise exception 'VALIDATION_FAILED: the item has not been marked as received' using errcode = '22023';
  end if;
  if v_item.item_condition is null or v_item.item_condition not in ('unopened', 'good') then
    raise exception 'VALIDATION_FAILED: this item is not in a condition to be restocked' using errcode = '22023';
  end if;

  select oi.variant_id into v_variant from public.order_items oi where oi.id = v_item.order_item_id;
  if v_variant is null then
    raise exception 'VALIDATION_FAILED: this product variant no longer exists' using errcode = '22023';
  end if;

  update public.inventory i set on_hand = i.on_hand + v_item.quantity where i.variant_id = v_variant;
  if not found then
    raise exception 'NOT_FOUND: stock record not found' using errcode = 'P0002';
  end if;

  -- The unique index on (reference_id) for reason 'return_restock' refuses a second ledger row for this return item.
  insert into public.inventory_movements (variant_id, delta, reason, reference_type, reference_id, note, actor_id, is_demo)
  values (v_variant, v_item.quantity, 'return_restock', 'return_item', p_return_item_id, 'returned item put back in stock',
          p_actor_id, v_item.is_demo);

  update public.return_items ri set restocked_at = now() where ri.id = p_return_item_id;

  return jsonb_build_object('return_item_id', p_return_item_id, 'restocked', true, 'already', false);
end;
$$;

revoke all on function public.create_return_tx(uuid, uuid, uuid, text, text, jsonb, text[]) from public, anon, authenticated;
revoke all on function public.return_restock(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_return_tx(uuid, uuid, uuid, text, text, jsonb, text[]) to service_role;
grant execute on function public.return_restock(uuid, uuid) to service_role;

-- END OF FILE
