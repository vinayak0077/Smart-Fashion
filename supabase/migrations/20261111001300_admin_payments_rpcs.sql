-- @path: supabase/migrations/20261111001300_admin_payments_rpcs.sql
-- Smart Fashion | Phase 8-L | admin Payments (PART 7 section 13)
-- Permissions: payments.view (list, one payment, summary) and payments.reconcile (Cash on Delivery reconcile, private notes).
-- Every function checks the permission and a verified second factor (has_permission does both).
-- Payment status comes ONLY from the provider (verified answers and webhooks, written by server code). Staff can only
-- reconcile a Cash on Delivery payment: "collected" (payment paid, order payment_status paid) or "not collected"
-- (payment failed, order payment_status failed). An online payment is never changed here. Card details are never stored or shown:
-- the webhook payload column is NOT returned by any function below.
-- payments has NO version column: the version used for the "someone else saved first" check is updated_at in microseconds.
-- Private notes and reconcile history are written to order_events (append-only; event types payment_note, cod_collected,
-- cod_not_collected, metadata holds payment_id and reference). The payments table audit trigger is (re)attached below.
-- ASSUMED, check with t18: no trigger blocks this function from setting orders.payment_status; audit_log accepts entity type 'payments'.
-- Errors start with a code (VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, CONFLICT_VERSION).

create or replace function private.admin_pay_version(p_ts timestamptz)
returns bigint
language sql
immutable
set search_path = ''
as $$ select round(extract(epoch from p_ts) * 1000000)::bigint $$;

revoke all on function private.admin_pay_version(timestamptz) from public, anon, authenticated;

select private.attach_audit('public.payments', array['status','provider','method','amount_minor','paid_at','failure_code','reconciled_by','reconciled_at']);

-- ---- list (paged) with count cards -----------------------------------------------------------------------------------
-- p_query: search, filter (all | attention | pending | paid | failed | refunded | cod), sort_by (created_at | amount_minor | paid_at |
-- order_number | status), sort_dir, from, to (dates, India time, both included), include_demo, page, page_size, export (up to 5000 rows).
create or replace function public.admin_payments_list(p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_query ->> 'search', '')), '');
  v_like   text;
  v_filter text := coalesce(nullif(p_query ->> 'filter', ''), 'all');
  v_sort   text := coalesce(nullif(p_query ->> 'sort_by', ''), 'created_at');
  v_dir    text := case when lower(coalesce(p_query ->> 'sort_dir', 'desc')) = 'asc' then 'asc' else 'desc' end;
  v_demo   boolean;
  v_export boolean;
  v_from   timestamptz;
  v_to     timestamptz;
  v_page   integer;
  v_size   integer;
  v_result jsonb;
begin
  if not public.has_permission('payments.view') then
    raise exception 'FORBIDDEN: You are not allowed to view payments.' using errcode = '42501';
  end if;
  begin
    v_demo := coalesce((p_query ->> 'include_demo')::boolean, false);
    v_export := coalesce((p_query ->> 'export')::boolean, false);
    v_from := case when nullif(p_query ->> 'from', '') is null then null
                   else ((p_query ->> 'from')::date)::timestamp at time zone 'Asia/Kolkata' end;
    v_to := case when nullif(p_query ->> 'to', '') is null then null
                 else (((p_query ->> 'to')::date) + 1)::timestamp at time zone 'Asia/Kolkata' end;
    v_page := greatest(coalesce(nullif(p_query ->> 'page', '')::integer, 1), 1);
    v_size := least(greatest(coalesce(nullif(p_query ->> 'page_size', '')::integer, 25), 1), case when v_export then 5000 else 100 end);
  exception when others then
    raise exception 'VALIDATION_FAILED: Check the dates and the page values.' using errcode = '22023';
  end;
  if v_filter not in ('all', 'attention', 'pending', 'paid', 'failed', 'refunded', 'cod') then v_filter := 'all'; end if;
  if v_sort not in ('created_at', 'amount_minor', 'paid_at', 'order_number', 'status') then v_sort := 'created_at'; end if;
  v_like := case when v_search is null then null
                 else '%' || replace(replace(replace(lower(v_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;

  with base as (
    select p.id, p.order_id, o.order_number, o.customer_name, o.order_status, o.payment_status as order_payment_status,
           p.provider, p.method, p.status, p.amount_minor, p.currency, p.provider_order_id, p.provider_payment_id,
           p.failure_code, p.failure_reason, p.paid_at, p.reconciled_at, p.created_at, p.updated_at, p.is_demo,
           coalesce(rf.processed_minor, 0) as refunded_minor,
           coalesce(rf.open_minor, 0) as refund_open_minor,
           coalesce(rf.failed_count, 0) as refund_failed_count
    from public.payments p
    join public.orders o on o.id = p.order_id
    left join (
      select r.payment_id,
             sum(r.amount_minor) filter (where r.status = 'processed') as processed_minor,
             sum(r.amount_minor) filter (where r.status in ('pending', 'processing')) as open_minor,
             count(*) filter (where r.status = 'failed') as failed_count
      from public.refunds r
      where r.payment_id is not null
      group by r.payment_id
    ) rf on rf.payment_id = p.id
    where (v_demo or not p.is_demo)
      and (v_from is null or p.created_at >= v_from)
      and (v_to is null or p.created_at < v_to)
  ), flagged as (
    select b.*,
           ((b.provider = 'razorpay' and b.status = 'failed')
            or (b.provider = 'cod' and b.status in ('created', 'pending') and b.order_status = 'delivered')
            or b.refund_failed_count > 0) as needs_attention
    from base b
  ), filtered as (
    select f.*
    from flagged f
    where (v_filter = 'all'
           or (v_filter = 'attention' and f.needs_attention)
           or (v_filter = 'pending' and f.status in ('created', 'pending'))
           or (v_filter = 'paid' and f.status = 'paid')
           or (v_filter = 'failed' and f.status = 'failed')
           or (v_filter = 'refunded' and f.refunded_minor > 0)
           or (v_filter = 'cod' and f.provider = 'cod'))
      and (v_like is null
           or lower(f.order_number) like v_like
           or lower(coalesce(f.provider_payment_id, '')) like v_like
           or lower(coalesce(f.provider_order_id, '')) like v_like
           or lower(f.customer_name) like v_like)
  ), ordered as (
    select f.*,
           row_number() over (order by
             case when v_sort = 'created_at' and v_dir = 'asc' then f.created_at end asc,
             case when v_sort = 'created_at' and v_dir = 'desc' then f.created_at end desc,
             case when v_sort = 'amount_minor' and v_dir = 'asc' then f.amount_minor end asc,
             case when v_sort = 'amount_minor' and v_dir = 'desc' then f.amount_minor end desc,
             case when v_sort = 'paid_at' and v_dir = 'asc' then f.paid_at end asc nulls last,
             case when v_sort = 'paid_at' and v_dir = 'desc' then f.paid_at end desc nulls last,
             case when v_sort = 'order_number' and v_dir = 'asc' then f.order_number end asc,
             case when v_sort = 'order_number' and v_dir = 'desc' then f.order_number end desc,
             case when v_sort = 'status' and v_dir = 'asc' then f.status end asc,
             case when v_sort = 'status' and v_dir = 'desc' then f.status end desc,
             f.created_at desc, f.id) as rn
    from filtered f
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'counts', (select jsonb_build_object(
                 'all', count(*),
                 'attention', count(*) filter (where needs_attention),
                 'pending', count(*) filter (where status in ('created', 'pending')),
                 'paid', count(*) filter (where status = 'paid'),
                 'failed', count(*) filter (where status = 'failed'),
                 'refunded', count(*) filter (where refunded_minor > 0),
                 'cod', count(*) filter (where provider = 'cod')) from flagged),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', o.id, 'order_id', o.order_id, 'order_number', o.order_number, 'customer_name', o.customer_name,
               'order_status', o.order_status, 'order_payment_status', o.order_payment_status,
               'provider', o.provider, 'method', o.method, 'status', o.status, 'amount_minor', o.amount_minor,
               'currency', o.currency, 'provider_order_id', o.provider_order_id, 'provider_payment_id', o.provider_payment_id,
               'failure_code', o.failure_code, 'failure_reason', o.failure_reason, 'paid_at', o.paid_at,
               'reconciled_at', o.reconciled_at, 'created_at', o.created_at, 'refunded_minor', o.refunded_minor,
               'refund_open_minor', o.refund_open_minor, 'needs_attention', o.needs_attention, 'is_demo', o.is_demo,
               'version', private.admin_pay_version(o.updated_at)) order by o.rn)
      from ordered o
      where o.rn > (v_page - 1) * v_size and o.rn <= v_page * v_size), '[]'::jsonb))
  into v_result;

  return v_result;
end;
$$;

-- ---- one payment in full: order, attempts, provider events (no payload), refunds, history ------------------------------
create or replace function public.admin_payment_get(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pay  record;
  v_ord  record;
  v_ref  record;
begin
  if not public.has_permission('payments.view') then
    raise exception 'FORBIDDEN: You are not allowed to view payments.' using errcode = '42501';
  end if;
  select p.* into v_pay from public.payments p where p.id = p_id;
  if not found then
    raise exception 'NOT_FOUND: That payment does not exist.' using errcode = 'P0002';
  end if;
  select o.id, o.order_number, o.customer_name, o.order_status, o.payment_status, o.payment_method, o.total_minor
    into v_ord from public.orders o where o.id = v_pay.order_id;

  select coalesce(sum(r.amount_minor) filter (where r.status = 'processed'), 0) as processed_minor,
         coalesce(sum(r.amount_minor) filter (where r.status in ('pending', 'processing')), 0) as open_minor
    into v_ref from public.refunds r where r.payment_id = p_id;

  return jsonb_build_object(
    'payment', jsonb_build_object(
      'id', v_pay.id, 'order_id', v_pay.order_id, 'provider', v_pay.provider, 'method', v_pay.method, 'status', v_pay.status,
      'amount_minor', v_pay.amount_minor, 'currency', v_pay.currency, 'provider_order_id', v_pay.provider_order_id,
      'provider_payment_id', v_pay.provider_payment_id, 'signature_verified', v_pay.signature_verified_at is not null,
      'failure_code', v_pay.failure_code, 'failure_reason', v_pay.failure_reason, 'paid_at', v_pay.paid_at,
      'reconciled_at', v_pay.reconciled_at, 'created_at', v_pay.created_at, 'is_demo', v_pay.is_demo,
      'refunded_minor', v_ref.processed_minor, 'refund_open_minor', v_ref.open_minor,
      'version', private.admin_pay_version(v_pay.updated_at)),
    'order', jsonb_build_object(
      'id', v_ord.id, 'order_number', v_ord.order_number, 'customer_name', v_ord.customer_name,
      'order_status', v_ord.order_status, 'payment_status', v_ord.payment_status,
      'payment_method', v_ord.payment_method, 'total_minor', v_ord.total_minor),
    'attempts', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'provider', a.provider, 'status', a.status,
               'amount_minor', a.amount_minor, 'created_at', a.created_at) order by a.created_at desc)
      from public.payments a where a.order_id = v_pay.order_id and a.id <> v_pay.id), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('event_type', e.event_type, 'provider_event_id', e.provider_event_id,
               'signature_valid', e.signature_valid, 'processing_status', e.processing_status,
               'processing_note', e.processing_note, 'received_at', e.received_at) order by e.received_at desc)
      from (select * from public.payment_events pe
            where pe.payment_id = p_id or (pe.payment_id is null and pe.order_id = v_pay.order_id)
            order by pe.received_at desc limit 50) e), '[]'::jsonb),
    'refunds', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'amount_minor', r.amount_minor, 'status', r.status, 'reason', r.reason,
               'provider_refund_id', r.provider_refund_id, 'failure_reason', r.failure_reason,
               'return_request_id', r.return_request_id, 'processed_at', r.processed_at, 'created_at', r.created_at)
               order by r.created_at desc)
      from public.refunds r where r.payment_id = p_id), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('event_type', h.event_type, 'note', h.reason,
               'reference', h.metadata ->> 'reference', 'actor_id', h.actor_id, 'created_at', h.created_at)
               order by h.created_at desc)
      from (select * from public.order_events oe
            where oe.order_id = v_pay.order_id
              and oe.event_type in ('payment_note', 'cod_collected', 'cod_not_collected')
              and oe.metadata ->> 'payment_id' = p_id::text
            order by oe.created_at desc limit 50) h), '[]'::jsonb));
end;
$$;

-- ---- summary for a date range (definitions are printed on the page) -------------------------------------------------------
-- p_query: from, to (dates, India time, both included), include_demo.
-- collected = payments that became paid in the range; refunded = refunds processed in the range;
-- pending / failed = payments created in the range that are still open / failed.
create or replace function public.admin_payments_summary(p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_demo   boolean;
  v_from   timestamptz;
  v_to     timestamptz;
  v_online bigint;
  v_cod    bigint;
  v_ref    bigint;
  v_pend   bigint;
  v_fail   bigint;
  v_n      bigint;
begin
  if not public.has_permission('payments.view') then
    raise exception 'FORBIDDEN: You are not allowed to view payments.' using errcode = '42501';
  end if;
  begin
    v_demo := coalesce((p_query ->> 'include_demo')::boolean, false);
    v_from := case when nullif(p_query ->> 'from', '') is null then null
                   else ((p_query ->> 'from')::date)::timestamp at time zone 'Asia/Kolkata' end;
    v_to := case when nullif(p_query ->> 'to', '') is null then null
                 else (((p_query ->> 'to')::date) + 1)::timestamp at time zone 'Asia/Kolkata' end;
  exception when others then
    raise exception 'VALIDATION_FAILED: Check the dates.' using errcode = '22023';
  end;

  select coalesce(sum(p.amount_minor) filter (where p.provider <> 'cod'), 0),
         coalesce(sum(p.amount_minor) filter (where p.provider = 'cod'), 0)
    into v_online, v_cod
  from public.payments p
  where p.status = 'paid' and (v_demo or not p.is_demo)
    and (v_from is null or p.paid_at >= v_from) and (v_to is null or p.paid_at < v_to);

  select coalesce(sum(r.amount_minor), 0) into v_ref
  from public.refunds r
  where r.status = 'processed' and (v_demo or not r.is_demo)
    and (v_from is null or r.processed_at >= v_from) and (v_to is null or r.processed_at < v_to);

  select coalesce(sum(p.amount_minor) filter (where p.status in ('created', 'pending')), 0),
         count(*) filter (where p.status = 'failed'),
         count(*)
    into v_pend, v_fail, v_n
  from public.payments p
  where (v_demo or not p.is_demo)
    and (v_from is null or p.created_at >= v_from) and (v_to is null or p.created_at < v_to);

  return jsonb_build_object(
    'collected_minor', v_online + v_cod, 'online_collected_minor', v_online, 'cod_collected_minor', v_cod,
    'refunded_minor', v_ref, 'pending_minor', v_pend, 'failed_count', v_fail, 'payment_count', v_n);
end;
$$;

-- ---- Cash on Delivery reconcile -------------------------------------------------------------------------------------------
-- p_outcome: collected | not_collected. A note of 3 to 500 characters is required; the reference (courier receipt) is optional.
create or replace function public.admin_payment_reconcile(
  p_id uuid, p_outcome text, p_note text, p_reference text default null, p_expected_version bigint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_ord      record;
  v_pay      record;
  v_note     text := left(btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')), 500);
  v_ref      text := nullif(left(btrim(regexp_replace(coalesce(p_reference, ''), '\s+', ' ', 'g')), 60), '');
  v_updated  timestamptz;
  v_event    text;
begin
  if not public.has_permission('payments.reconcile') then
    raise exception 'FORBIDDEN: You are not allowed to reconcile payments.' using errcode = '42501';
  end if;
  if p_outcome is null or p_outcome not in ('collected', 'not_collected') then
    raise exception 'VALIDATION_FAILED: Choose collected or not collected.' using errcode = '22023';
  end if;
  if char_length(v_note) < 3 then
    raise exception 'VALIDATION_FAILED: Write a note of at least 3 characters.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reference, ''))) > 60 then
    raise exception 'VALIDATION_FAILED: Keep the reference under 60 characters.' using errcode = '22023';
  end if;

  select p.order_id into v_order_id from public.payments p where p.id = p_id;
  if not found then
    raise exception 'NOT_FOUND: That payment does not exist.' using errcode = 'P0002';
  end if;
  -- Same lock order as refund_prepare: order first, then payment.
  select o.id, o.order_status, o.payment_status into v_ord from public.orders o where o.id = v_order_id for update;
  select p.id, p.provider, p.status, p.updated_at into v_pay from public.payments p where p.id = p_id for update;

  if p_expected_version is not null and private.admin_pay_version(v_pay.updated_at) <> p_expected_version then
    raise exception 'CONFLICT_VERSION: This payment was changed by someone else. Reload and try again.' using errcode = '40001';
  end if;
  if v_pay.provider <> 'cod' then
    raise exception 'VALIDATION_FAILED: Only Cash on Delivery can be reconciled by hand. Online payments are confirmed by the payment provider.' using errcode = '22023';
  end if;
  if v_pay.status not in ('created', 'pending') then
    raise exception 'VALIDATION_FAILED: This payment was already reconciled.' using errcode = '22023';
  end if;
  if p_outcome = 'collected' and v_ord.order_status not in ('shipped', 'delivered') then
    raise exception 'VALIDATION_FAILED: Cash can be marked as collected only after the order has been shipped.' using errcode = '22023';
  end if;

  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  if p_outcome = 'collected' then
    update public.payments
       set status = 'paid', paid_at = now(), reconciled_by = auth.uid(), reconciled_at = now()
     where id = p_id returning updated_at into v_updated;
    update public.orders set payment_status = 'paid' where id = v_order_id and payment_status in ('unpaid', 'pending');
    v_event := 'cod_collected';
  else
    update public.payments
       set status = 'failed', failure_code = 'cod_not_collected', failure_reason = left(v_note, 200),
           reconciled_by = auth.uid(), reconciled_at = now()
     where id = p_id returning updated_at into v_updated;
    update public.orders set payment_status = 'failed' where id = v_order_id and payment_status in ('unpaid', 'pending');
    v_event := 'cod_not_collected';
  end if;

  insert into public.order_events (order_id, event_type, reason, actor_id, actor_type, visibility, metadata)
  values (v_order_id, v_event, v_note, auth.uid(), 'staff', 'staff',
          jsonb_build_object('payment_id', p_id, 'reference', v_ref));

  return jsonb_build_object('id', p_id, 'status', case p_outcome when 'collected' then 'paid' else 'failed' end,
                            'version', private.admin_pay_version(v_updated), 'changed', true);
end;
$$;

-- ---- private staff note on a payment (investigating a failure, for example) -----------------------------------------------
create or replace function public.admin_payment_add_note(p_id uuid, p_note text, p_reference text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_note     text := left(btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')), 500);
  v_ref      text := nullif(left(btrim(regexp_replace(coalesce(p_reference, ''), '\s+', ' ', 'g')), 60), '');
  v_event_id bigint;
begin
  if not public.has_permission('payments.reconcile') then
    raise exception 'FORBIDDEN: You are not allowed to add payment notes.' using errcode = '42501';
  end if;
  if char_length(v_note) < 3 then
    raise exception 'VALIDATION_FAILED: Write a note of at least 3 characters.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reference, ''))) > 60 then
    raise exception 'VALIDATION_FAILED: Keep the reference under 60 characters.' using errcode = '22023';
  end if;
  select p.order_id into v_order_id from public.payments p where p.id = p_id;
  if not found then
    raise exception 'NOT_FOUND: That payment does not exist.' using errcode = 'P0002';
  end if;
  insert into public.order_events (order_id, event_type, reason, actor_id, actor_type, visibility, metadata)
  values (v_order_id, 'payment_note', v_note, auth.uid(), 'staff', 'staff',
          jsonb_build_object('payment_id', p_id, 'reference', v_ref))
  returning id into v_event_id;
  return jsonb_build_object('id', p_id, 'event_id', v_event_id);
end;
$$;

revoke all on function public.admin_payments_list(jsonb) from public, anon;
revoke all on function public.admin_payment_get(uuid) from public, anon;
revoke all on function public.admin_payments_summary(jsonb) from public, anon;
revoke all on function public.admin_payment_reconcile(uuid, text, text, text, bigint) from public, anon;
revoke all on function public.admin_payment_add_note(uuid, text, text) from public, anon;
grant execute on function public.admin_payments_list(jsonb) to authenticated;
grant execute on function public.admin_payment_get(uuid) to authenticated;
grant execute on function public.admin_payments_summary(jsonb) to authenticated;
grant execute on function public.admin_payment_reconcile(uuid, text, text, text, bigint) to authenticated;
grant execute on function public.admin_payment_add_note(uuid, text, text) to authenticated;

-- END OF FILE
