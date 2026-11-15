-- @path: supabase/migrations/20261111000600_admin_returns_rpcs.sql
-- Smart Fashion | Phase 8-E | admin returns and refunds functions (PLAN_P8-E 005)
-- Every function checks the permission itself (has_permission also needs the verified second factor, aal2).
--   admin_returns_list(p_query jsonb)                          returns.view  -> { total, counts, rows }
--   admin_return_get(p_return_id uuid)                         returns.view  -> { request, order, items, events, refunds, payments, window_days, refundable_minor }
--   admin_return_change_status(id, to_status, reason)          returns.manage -> under_review | approved | rejected | closed (review steps only)
--   admin_return_mark_received(id, items jsonb)                returns.manage -> item_received + ONE restock per good item (calls return_restock)
--   admin_return_refund_begin(id)                              refunds.manage -> sets refund_processing BEFORE the create-refund Edge Function runs
--   admin_return_refund_abort(id)                              refunds.manage -> undoes refund_processing when the refund never started
--   admin_return_add_note(id, note)                            returns.manage -> staff-only order event
-- Rules kept here: nothing in this file creates, finishes or fakes a refund (only the create-refund Edge Function does, through
-- refund_prepare / refund_finish); nothing sets "refunded"; staff can never set refund_processing or refunded by a plain status change.
-- Staff reasons stay in staff-visibility events. The customer only gets an email with the new status (no staff text).
-- Errors: FORBIDDEN, NOT_FOUND, VALIDATION_FAILED (same "CODE: text" style as the orders functions).
-- Safe to re-run (create or replace).

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal: queue the "return_update" email once per status. Never blocks the change.
create or replace function private.queue_return_update(p_return_id uuid, p_status text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_label text;
  v_o     record;
begin
  v_label := case p_status
    when 'approved' then 'Approved'
    when 'rejected' then 'Rejected'
    when 'item_received' then 'Item received'
    when 'closed' then 'Closed'
    else null end;
  if v_label is null then
    return;
  end if;
  select o.id, o.order_number, o.contact_email, o.user_id into v_o
    from public.return_requests r join public.orders o on o.id = r.order_id
   where r.id = p_return_id;
  if not found then
    return;
  end if;
  begin
    insert into public.email_outbox (template, to_email, to_user_id, related_order_id, payload, dedupe_key)
    values ('return_update', v_o.contact_email, v_o.user_id, v_o.id,
            jsonb_build_object('order_number', v_o.order_number, 'status_label', v_label, 'note', ''),
            'return_update:' || p_return_id::text || ':' || p_status);
  exception
    when unique_violation then null;
    when others then raise warning 'return update email not queued: %', sqlerrm;
  end;
end;
$$;
revoke all on function private.queue_return_update(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_returns_list(p_query jsonb default '{}'::jsonb)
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
  v_status text  := coalesce(v_q->>'status', 'all');
  v_type   text  := coalesce(v_q->>'type', 'all');
  v_sort   text  := coalesce(v_q->>'sort', 'created_at');
  v_dir    text  := case when v_q->>'direction' = 'asc' then 'asc' else 'desc' end;
  v_page   integer;
  v_size   integer;
  v_result jsonb;
begin
  if not public.has_permission('returns.view') then
    raise exception 'FORBIDDEN: you cannot view returns' using errcode = '42501';
  end if;
  if v_status not in ('all','open','submitted','under_review','approved','rejected','item_received','refund_processing','refunded','closed') then
    v_status := 'all';
  end if;
  if v_type not in ('all','cancellation','return','refund') then
    v_type := 'all';
  end if;
  if v_sort not in ('created_at','order_number','customer','status','request_type') then
    v_sort := 'created_at';
  end if;
  v_page := case when (v_q->>'page') ~ '^[0-9]{1,6}$' then greatest((v_q->>'page')::integer, 1) else 1 end;
  v_size := case when (v_q->>'page_size') ~ '^[0-9]{1,4}$' then least(greatest((v_q->>'page_size')::integer, 1), 5000) else 25 end;
  v_pat  := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  with base as (
    select r.id, r.order_id, o.order_number, o.customer_name, o.contact_email, r.created_at, r.request_type, r.status, r.reason_code,
           (select count(*) from public.return_items ri where ri.return_request_id = r.id)::integer as item_count,
           (select sum(oi.unit_price_minor * ri.quantity) from public.return_items ri
              join public.order_items oi on oi.id = ri.order_item_id where ri.return_request_id = r.id) as requested_amount_minor,
           (select sum(f.amount_minor) from public.refunds f where f.return_request_id = r.id and f.status <> 'failed') as approved_amount_minor,
           exists (select 1 from public.refunds f where f.return_request_id = r.id and f.status in ('pending','processing')) as has_pending_refund
      from public.return_requests r
      join public.orders o on o.id = r.order_id
     where (v_search = ''
            or o.order_number ilike v_pat escape '\'
            or o.customer_name ilike v_pat escape '\'
            or o.contact_email ilike v_pat escape '\')
       and (v_type = 'all' or r.request_type = v_type)
  ),
  matched as (
    select b.* from base b
     where v_status = 'all'
        or (v_status = 'open' and b.status in ('submitted','under_review','approved','item_received','refund_processing'))
        or b.status = v_status
  ),
  ranked as (
    select m.*, row_number() over (
      order by
        case when v_sort = 'order_number' and v_dir = 'asc'  then m.order_number end asc,
        case when v_sort = 'order_number' and v_dir = 'desc' then m.order_number end desc,
        case when v_sort = 'customer'     and v_dir = 'asc'  then lower(m.customer_name) end asc,
        case when v_sort = 'customer'     and v_dir = 'desc' then lower(m.customer_name) end desc,
        case when v_sort = 'status'       and v_dir = 'asc'  then m.status end asc,
        case when v_sort = 'status'       and v_dir = 'desc' then m.status end desc,
        case when v_sort = 'request_type' and v_dir = 'asc'  then m.request_type end asc,
        case when v_sort = 'request_type' and v_dir = 'desc' then m.request_type end desc,
        case when v_sort = 'created_at'   and v_dir = 'asc'  then m.created_at end asc,
        case when v_sort = 'created_at'   and v_dir = 'desc' then m.created_at end desc,
        m.created_at desc, m.id
    ) as rn
    from matched m
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'counts', (select jsonb_build_object(
                 'all', count(*),
                 'open', count(*) filter (where status in ('submitted','under_review','approved','item_received','refund_processing')),
                 'submitted', count(*) filter (where status = 'submitted'),
                 'under_review', count(*) filter (where status = 'under_review'),
                 'approved', count(*) filter (where status = 'approved'),
                 'rejected', count(*) filter (where status = 'rejected'),
                 'item_received', count(*) filter (where status = 'item_received'),
                 'refund_processing', count(*) filter (where status = 'refund_processing'),
                 'refunded', count(*) filter (where status = 'refunded'),
                 'closed', count(*) filter (where status = 'closed')
               ) from base),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'order_id', p.order_id, 'order_number', p.order_number,
                 'customer_name', p.customer_name, 'contact_email', p.contact_email, 'created_at', p.created_at,
                 'request_type', p.request_type, 'status', p.status, 'reason_code', p.reason_code,
                 'item_count', p.item_count, 'requested_amount_minor', p.requested_amount_minor,
                 'approved_amount_minor', p.approved_amount_minor, 'has_pending_refund', p.has_pending_refund)
               order by p.rn)
               from ranked p where p.rn > (v_page - 1) * v_size and p.rn <= v_page * v_size), '[]'::jsonb))
  into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_return_get(p_return_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req        jsonb;
  v_order_id   uuid;
  v_order      jsonb;
  v_pay        record;
  v_refundable bigint := 0;
  v_window     integer;
  v_setting    jsonb;
begin
  if not public.has_permission('returns.view') then
    raise exception 'FORBIDDEN: you cannot view returns' using errcode = '42501';
  end if;

  select to_jsonb(r) - 'idempotency_key' into v_req from public.return_requests r where r.id = p_return_id;
  if v_req is null then
    raise exception 'NOT_FOUND: return request not found' using errcode = 'P0002';
  end if;
  v_order_id := (v_req->>'order_id')::uuid;

  select jsonb_build_object('id', o.id, 'order_number', o.order_number, 'customer_name', o.customer_name,
                            'contact_email', o.contact_email, 'contact_phone', o.contact_phone,
                            'order_status', o.order_status, 'payment_status', o.payment_status, 'payment_method', o.payment_method,
                            'total_minor', o.total_minor, 'placed_at', o.placed_at, 'delivered_at', o.delivered_at)
    into v_order from public.orders o where o.id = v_order_id;

  select p.id, p.amount_minor into v_pay
    from public.payments p
   where p.order_id = v_order_id and p.provider = 'razorpay' and p.status = 'paid'
   order by p.paid_at desc nulls last limit 1;
  if found then
    v_refundable := v_pay.amount_minor - coalesce((select sum(f.amount_minor) from public.refunds f
                       where f.payment_id = v_pay.id and f.status in ('pending','processing','processed')), 0);
  end if;

  select s.value into v_setting from public.settings_public s where s.key = 'return_window_days';
  if found and jsonb_typeof(v_setting) = 'number' then
    v_window := (v_setting #>> '{}')::numeric::integer;
  end if;

  return jsonb_build_object(
    'request', v_req,
    'order', v_order,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', ri.id, 'order_item_id', ri.order_item_id, 'quantity', ri.quantity, 'item_condition', ri.item_condition,
                 'received_at', ri.received_at, 'restocked_at', ri.restocked_at,
                 'product_name', oi.product_name, 'sku', oi.sku, 'color', oi.color, 'size', oi.size, 'image_path', oi.image_path,
                 'unit_price_minor', oi.unit_price_minor, 'bought_quantity', oi.quantity)
               order by ri.created_at, ri.id)
               from public.return_items ri join public.order_items oi on oi.id = ri.order_item_id
              where ri.return_request_id = p_return_id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', e.id, 'event_type', e.event_type, 'reason', e.reason, 'actor_id', e.actor_id, 'actor_type', e.actor_type,
                 'visibility', e.visibility, 'metadata', e.metadata, 'created_at', e.created_at)
               order by e.created_at desc, e.id desc)
               from public.order_events e
              where e.order_id = v_order_id
                and (e.metadata->>'return_request_id' = p_return_id::text
                     or e.metadata->>'refund_id' in (select f.id::text from public.refunds f where f.return_request_id = p_return_id))), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', f.id, 'amount_minor', f.amount_minor, 'status', f.status, 'reason', f.reason, 'failure_reason', f.failure_reason,
                 'return_request_id', f.return_request_id, 'processed_at', f.processed_at, 'created_at', f.created_at)
               order by f.created_at desc, f.id)
               from public.refunds f where f.order_id = v_order_id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'provider', p.provider, 'status', p.status, 'amount_minor', p.amount_minor, 'paid_at', p.paid_at)
               order by p.created_at desc, p.id)
               from public.payments p where p.order_id = v_order_id), '[]'::jsonb),
    'window_days', v_window,
    'refundable_minor', greatest(v_refundable, 0)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Review steps only. "item received" has its own function (it needs the condition of every item); refund steps come from the refund function.
create or replace function public.admin_return_change_status(p_return_id uuid, p_to_status text, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r       record;
  v_reason  text := nullif(btrim(p_reason), '');
  v_allowed text[];
begin
  if not public.has_permission('returns.manage') then
    raise exception 'FORBIDDEN: you cannot change returns' using errcode = '42501';
  end if;
  if p_to_status is null or p_to_status not in ('under_review','approved','rejected','closed') then
    raise exception 'VALIDATION_FAILED: choose a valid status' using errcode = '22023';
  end if;
  if p_to_status = 'rejected' and (v_reason is null or length(v_reason) < 5) then
    raise exception 'VALIDATION_FAILED: give a reason of at least 5 characters' using errcode = '22023';
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'VALIDATION_FAILED: the reason can have at most 500 characters' using errcode = '22023';
  end if;

  select r.id, r.order_id, r.status into v_r from public.return_requests r where r.id = p_return_id for update;
  if not found then
    raise exception 'NOT_FOUND: return request not found' using errcode = 'P0002';
  end if;

  v_allowed := case v_r.status
    when 'submitted' then array['under_review','rejected']
    when 'under_review' then array['approved','rejected']
    when 'approved' then array['closed']
    when 'rejected' then array['closed']
    when 'item_received' then array['closed']
    when 'refunded' then array['closed']
    else array[]::text[] end;
  if not (p_to_status = any (v_allowed)) then
    raise exception 'VALIDATION_FAILED: this request cannot move from % to %', v_r.status, p_to_status using errcode = '22023';
  end if;

  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  update public.return_requests r
     set status = p_to_status,
         staff_note = coalesce(v_reason, r.staff_note),
         reviewed_by = case when p_to_status in ('under_review','approved','rejected') then auth.uid() else r.reviewed_by end,
         reviewed_at = case when p_to_status in ('under_review','approved','rejected') then now() else r.reviewed_at end,
         closed_at = case when p_to_status = 'closed' then now() else r.closed_at end
   where r.id = p_return_id;

  insert into public.order_events (order_id, event_type, reason, actor_id, actor_type, visibility, metadata)
  values (v_r.order_id, 'return_decision', v_reason, auth.uid(), 'staff', 'staff',
          jsonb_build_object('return_request_id', p_return_id, 'from_status', v_r.status, 'to_status', p_to_status));

  perform private.queue_return_update(p_return_id, p_to_status);
  return jsonb_build_object('return_id', p_return_id, 'from_status', v_r.status, 'to_status', p_to_status);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- p_items = [{ "return_item_id": "...", "condition": "unopened|good|damaged|not_as_described" }, ...] covering EVERY item of the request.
-- unopened and good items go back to stock through return_restock (credited once per item; a second call does nothing).
create or replace function public.admin_return_mark_received(p_return_id uuid, p_items jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r        record;
  v_ri       record;
  v_el       jsonb;
  v_cond     text;
  v_total    integer;
  v_restock  integer := 0;
  v_skipped  integer := 0;
begin
  if not public.has_permission('returns.manage') then
    raise exception 'FORBIDDEN: you cannot change returns' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then
    raise exception 'VALIDATION_FAILED: choose the condition of every item' using errcode = '22023';
  end if;

  select r.id, r.order_id, r.request_type, r.status into v_r from public.return_requests r where r.id = p_return_id for update;
  if not found then
    raise exception 'NOT_FOUND: return request not found' using errcode = 'P0002';
  end if;
  if v_r.request_type <> 'return' or v_r.status <> 'approved' then
    raise exception 'VALIDATION_FAILED: only an approved return can be marked as received' using errcode = '22023';
  end if;

  select count(*) into v_total from public.return_items ri where ri.return_request_id = p_return_id;
  if v_total <> jsonb_array_length(p_items) then
    raise exception 'VALIDATION_FAILED: choose the condition of every item' using errcode = '22023';
  end if;

  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);

  for v_ri in select ri.id from public.return_items ri where ri.return_request_id = p_return_id order by ri.id for update loop
    select e into v_el from jsonb_array_elements(p_items) e where e ->> 'return_item_id' = v_ri.id::text limit 1;
    v_cond := v_el ->> 'condition';
    if v_el is null or v_cond is null or v_cond not in ('unopened','good','damaged','not_as_described') then
      raise exception 'VALIDATION_FAILED: choose the condition of every item' using errcode = '22023';
    end if;
    update public.return_items ri set item_condition = v_cond, received_at = now() where ri.id = v_ri.id;
    if v_cond in ('unopened','good') then
      perform public.return_restock(v_ri.id, auth.uid());
      v_restock := v_restock + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  update public.return_requests r set status = 'item_received' where r.id = p_return_id;

  insert into public.order_events (order_id, event_type, actor_id, actor_type, visibility, metadata)
  values (v_r.order_id, 'return_received', auth.uid(), 'staff', 'staff',
          jsonb_build_object('return_request_id', p_return_id, 'restocked', v_restock, 'not_restocked', v_skipped));

  perform private.queue_return_update(p_return_id, 'item_received');
  return jsonb_build_object('return_id', p_return_id, 'status', 'item_received', 'restocked', v_restock, 'not_restocked', v_skipped);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Step 1 of a refund: the request moves to refund_processing (refund_finish can only move it on to refunded from there).
-- Step 2 (the page/service) calls the create-refund Edge Function. This function creates NO refund and moves no money.
create or replace function public.admin_return_refund_begin(p_return_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r     record;
  v_o     record;
begin
  if not public.has_permission('refunds.manage') then
    raise exception 'FORBIDDEN: you cannot refund orders' using errcode = '42501';
  end if;
  select r.id, r.order_id, r.request_type, r.status into v_r from public.return_requests r where r.id = p_return_id for update;
  if not found then
    raise exception 'NOT_FOUND: return request not found' using errcode = 'P0002';
  end if;
  if v_r.status not in ('approved','item_received','refund_processing') then
    raise exception 'VALIDATION_FAILED: approve the request before refunding it' using errcode = '22023';
  end if;
  if v_r.request_type <> 'return' and v_r.status = 'item_received' then
    raise exception 'VALIDATION_FAILED: this request has no item to receive' using errcode = '22023';
  end if;
  select o.payment_method, o.payment_status into v_o from public.orders o where o.id = v_r.order_id;
  if v_o.payment_method <> 'online' or v_o.payment_status not in ('paid','partially_refunded') then
    raise exception 'VALIDATION_FAILED: only a paid online order can be refunded here; cash on delivery refunds are handled under Payments' using errcode = '22023';
  end if;

  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  if v_r.status <> 'refund_processing' then
    update public.return_requests r set status = 'refund_processing' where r.id = p_return_id;
    insert into public.order_events (order_id, event_type, actor_id, actor_type, visibility, metadata)
    values (v_r.order_id, 'return_refund_begin', auth.uid(), 'staff', 'staff',
            jsonb_build_object('return_request_id', p_return_id, 'from_status', v_r.status));
  end if;
  return jsonb_build_object('return_id', p_return_id, 'order_id', v_r.order_id, 'status', 'refund_processing', 'previous_status', v_r.status);
end;
$$;

-- Undo step 1 when the refund never started (no pending, processing or processed refund is linked to this request).
create or replace function public.admin_return_refund_abort(p_return_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_r        record;
  v_back     text;
begin
  if not public.has_permission('refunds.manage') then
    raise exception 'FORBIDDEN: you cannot refund orders' using errcode = '42501';
  end if;
  select r.id, r.order_id, r.status into v_r from public.return_requests r where r.id = p_return_id for update;
  if not found then
    raise exception 'NOT_FOUND: return request not found' using errcode = 'P0002';
  end if;
  if v_r.status <> 'refund_processing'
     or exists (select 1 from public.refunds f where f.return_request_id = p_return_id and f.status in ('pending','processing','processed')) then
    return jsonb_build_object('return_id', p_return_id, 'status', v_r.status, 'reverted', false);
  end if;
  v_back := case when exists (select 1 from public.return_items ri where ri.return_request_id = p_return_id and ri.received_at is not null)
                 then 'item_received' else 'approved' end;
  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  update public.return_requests r set status = v_back where r.id = p_return_id;
  insert into public.order_events (order_id, event_type, actor_id, actor_type, visibility, metadata)
  values (v_r.order_id, 'return_refund_abort', auth.uid(), 'staff', 'staff',
          jsonb_build_object('return_request_id', p_return_id, 'to_status', v_back));
  return jsonb_build_object('return_id', p_return_id, 'status', v_back, 'reverted', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_return_add_note(p_return_id uuid, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note     text := btrim(coalesce(p_note, ''));
  v_order_id uuid;
  v_id       bigint;
begin
  if not public.has_permission('returns.manage') then
    raise exception 'FORBIDDEN: you cannot change returns' using errcode = '42501';
  end if;
  if length(v_note) < 1 or length(v_note) > 1000 then
    raise exception 'VALIDATION_FAILED: the note needs 1 to 1000 characters' using errcode = '22023';
  end if;
  select r.order_id into v_order_id from public.return_requests r where r.id = p_return_id;
  if not found then
    raise exception 'NOT_FOUND: return request not found' using errcode = 'P0002';
  end if;
  insert into public.order_events (order_id, event_type, reason, actor_id, actor_type, visibility, metadata)
  values (v_order_id, 'return_note', v_note, auth.uid(), 'staff', 'staff', jsonb_build_object('return_request_id', p_return_id))
  returning id into v_id;
  return jsonb_build_object('return_id', p_return_id, 'event_id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function public.admin_returns_list(jsonb) from public, anon;
revoke all on function public.admin_return_get(uuid) from public, anon;
revoke all on function public.admin_return_change_status(uuid, text, text) from public, anon;
revoke all on function public.admin_return_mark_received(uuid, jsonb) from public, anon;
revoke all on function public.admin_return_refund_begin(uuid) from public, anon;
revoke all on function public.admin_return_refund_abort(uuid) from public, anon;
revoke all on function public.admin_return_add_note(uuid, text) from public, anon;
grant execute on function public.admin_returns_list(jsonb) to authenticated;
grant execute on function public.admin_return_get(uuid) to authenticated;
grant execute on function public.admin_return_change_status(uuid, text, text) to authenticated;
grant execute on function public.admin_return_mark_received(uuid, jsonb) to authenticated;
grant execute on function public.admin_return_refund_begin(uuid) to authenticated;
grant execute on function public.admin_return_refund_abort(uuid) to authenticated;
grant execute on function public.admin_return_add_note(uuid, text) to authenticated;

-- END OF FILE
