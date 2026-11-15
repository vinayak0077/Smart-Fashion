-- @path: supabase/tests/db/t10_admin_orders.sql
-- Smart Fashion | Phase 8-D | test t10: admin orders functions (permissions, list filters/search/sort/paging, one order in full,
-- mark viewed, staff status changes through transition_order, refused moves, staff reasons hidden from customers,
-- paid status never touched, tracking, internal notes, history cannot be changed).
-- Run in the Supabase SQL Editor AFTER migration 20261111000500_admin_orders_rpcs.sql.
-- Development project only. Needs one active staff member who may orders.manage (your Owner).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 27 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.

create or replace function pg_temp.t10_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

do $t10$
declare
  v_staff uuid;
  v_res   text[] := '{}';
  v_err   text;
  v_r     jsonb;
  v_a     uuid;
  v_b     uuid;
  v_c     uuid;
  v_d     uuid;
  v_note  text := 't10 secret staff note';
  v_fail  text;
  v_n     integer;
  v_o     record;
  v_ra    jsonb;
  v_rb    jsonb;
  v_rc    jsonb;
  v_rd    jsonb;
  v_rt    jsonb;
  v_rn    jsonb;
  v_ev_a  text;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'orders.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with orders.manage';
  end if;

  -- fixtures (as the database owner). A, D: processing + paid. B: waiting for online payment. C: cash on delivery, awaiting confirmation.
  insert into public.orders (order_number, customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_status,
                             payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('ZZT10-A', 'T10 Asha', 't10-a@example.com', '+919999900001', gen_random_uuid(), 'processing', 'paid', 'online', 100000, 100000, '{"line1":"x"}', true)
  returning id into v_a;
  insert into public.orders (order_number, customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_status,
                             payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('ZZT10-B', 'T10 Bela', 't10-b@example.com', '+919999900002', gen_random_uuid(), 'pending_payment', 'unpaid', 'online', 100000, 100000, '{"line1":"x"}', true)
  returning id into v_b;
  insert into public.orders (order_number, customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_status,
                             payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('ZZT10-C', 'T10 Chen', 't10-c@example.com', '+919999900003', gen_random_uuid(), 'awaiting_confirmation', 'unpaid', 'cod', 100000, 100000, '{"line1":"x"}', true)
  returning id into v_c;
  insert into public.orders (order_number, customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_status,
                             payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('ZZT10-D', 'T10 Dev', 't10-d@example.com', '+919999900004', gen_random_uuid(), 'processing', 'paid', 'online', 100000, 100000, '{"line1":"x"}', true)
  returning id into v_d;
  insert into public.order_items (order_id, product_name, sku, color, size, unit_price_minor, quantity, line_subtotal_minor, is_demo)
  values (v_a, 'T10 shirt', 'ZZ-T10-M', 'Navy', 'M', 100000, 1, 100000, true);

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t10_try('select public.admin_orders_list(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t10_try(format('select public.admin_order_get(%L::uuid)', v_a));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 non-staff get refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t10_try(format('select public.admin_order_change_status(%L::uuid, ''packed'')', v_a));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 3 non-staff status change refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t10_try(format('select public.admin_order_add_note(%L::uuid, ''hello'')', v_a));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 4 non-staff note refused: ' || coalesce(v_err, 'no error') end;

  -- ===== staff with orders.manage =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- 5 list: search finds the 4 test orders; counts count them
  v_r := public.admin_orders_list('{"search":"zzt10"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 4 and (v_r -> 'counts' ->> 'all')::int = 4 then 'ok' else 'FAIL 5 list search: ' || v_r::text end;

  -- 6 filter processing = A and D
  v_r := public.admin_orders_list('{"search":"zzt10","filter":"processing"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 2 and (v_r -> 'counts' ->> 'processing')::int = 2 then 'ok' else 'FAIL 6 filter processing: ' || v_r::text end;

  -- 7 filter new = only C (awaiting confirmation, not yet viewed)
  v_r := public.admin_orders_list('{"search":"zzt10","filter":"new"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 1 and v_r -> 'rows' -> 0 ->> 'order_number' = 'ZZT10-C' and (v_r -> 'rows' -> 0 ->> 'is_new')::boolean
                         then 'ok' else 'FAIL 7 filter new: ' || v_r::text end;

  -- 8 sort by order number, last first, and paging
  v_r := public.admin_orders_list('{"search":"zzt10","sort":"order_number","direction":"desc"}'::jsonb);
  v_rt := public.admin_orders_list('{"search":"zzt10","page":2,"page_size":1}'::jsonb);
  v_res := v_res || case when v_r -> 'rows' -> 0 ->> 'order_number' = 'ZZT10-D' and (v_rt ->> 'total')::int = 4 and jsonb_array_length(v_rt -> 'rows') = 1
                         then 'ok' else 'FAIL 8 sort and paging: ' || v_r::text end;

  -- 9 one order in full: items, no secrets
  v_r := public.admin_order_get(v_a);
  v_res := v_res || case when jsonb_array_length(v_r -> 'items') = 1 and not (v_r -> 'order' ? 'guest_access_token_hash')
                          and not (v_r -> 'order' ? 'idempotency_key') and v_r -> 'order' ->> 'order_number' = 'ZZT10-A'
                         then 'ok' else 'FAIL 9 get order: ' || left(v_r::text, 300) end;

  -- 10 unknown order
  v_err := pg_temp.t10_try(format('select public.admin_order_get(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 10 unknown order: ' || coalesce(v_err, 'no error') end;

  -- 11 mark viewed: C is no longer "new"
  perform public.admin_order_mark_viewed(v_c);
  v_r := public.admin_orders_list('{"search":"zzt10","filter":"new"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 0 then 'ok' else 'FAIL 11 mark viewed: ' || v_r::text end;

  -- 12 an order waiting for payment cannot be confirmed by staff
  v_err := pg_temp.t10_try(format('select public.admin_order_change_status(%L::uuid, ''confirmed'')', v_b));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 12 unpaid order confirm refused: ' || coalesce(v_err, 'no error') end;

  -- 13 cancelling needs a reason
  v_err := pg_temp.t10_try(format('select public.admin_order_change_status(%L::uuid, ''cancelled'')', v_d));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 13 cancel without reason refused: ' || coalesce(v_err, 'no error') end;

  -- 14 a move that is not allowed (processing -> shipped), 15 staff cannot expire
  v_err := pg_temp.t10_try(format('select public.admin_order_change_status(%L::uuid, ''shipped'')', v_a));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 14 skipping a step refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t10_try(format('select public.admin_order_change_status(%L::uuid, ''expired'')', v_b));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 15 expire refused: ' || coalesce(v_err, 'no error') end;

  -- 16 tracking before packing is refused
  v_err := pg_temp.t10_try(format('select public.admin_order_set_tracking(%L::uuid, ''Delhivery'', ''DL123456'')', v_a));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 16 tracking before packed refused: ' || coalesce(v_err, 'no error') end;

  -- 17 A: processing -> packed -> shipped -> delivered
  v_ra := public.admin_order_change_status(v_a, 'packed', null);
  v_r  := public.admin_order_change_status(v_a, 'shipped');
  v_res := v_res || case when (v_ra ->> 'changed')::boolean and v_ra ->> 'to_status' = 'packed' and (v_r ->> 'changed')::boolean and v_r ->> 'to_status' = 'shipped'
                         then 'ok' else 'FAIL 17 packed then shipped: ' || v_ra::text || ' / ' || v_r::text end;

  -- 18 tracking: bad link and bad number refused, good one saved
  v_err := pg_temp.t10_try(format('select public.admin_order_set_tracking(%L::uuid, ''Delhivery'', ''DL123456'', ''http://x.example/t'')', v_a));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 18a http link refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t10_try(format('select public.admin_order_set_tracking(%L::uuid, ''Delhivery'', ''??'')', v_a));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 18b bad number refused: ' || coalesce(v_err, 'no error') end;
  v_rt := public.admin_order_set_tracking(v_a, 'Delhivery', 'DL123456', 'https://track.example/DL123456');

  v_rb := public.admin_order_change_status(v_a, 'delivered');

  -- 19 a delivered order cannot be cancelled
  v_err := pg_temp.t10_try(format('select public.admin_order_change_status(%L::uuid, ''cancelled'', ''changed my mind'')', v_a));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 19 cancel after delivery refused: ' || coalesce(v_err, 'no error') end;

  -- 20 D (paid) is cancelled with a reason
  v_rd := public.admin_order_change_status(v_d, 'cancelled', 'customer asked on the phone');

  -- notes
  v_rn := public.admin_order_add_note(v_a, v_note);
  v_err := pg_temp.t10_try(format('select public.admin_order_add_note(%L::uuid, ''   '')', v_a));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 21 empty note refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t10_try(format('select public.admin_order_add_note(%L::uuid, %L)', v_a, repeat('x', 1001)));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 22 long note refused: ' || coalesce(v_err, 'no error') end;

  execute 'reset role';

  -- ===== checks on the stored rows (as the database owner) =====
  select * into v_o from public.orders where id = v_a;
  v_res := v_res || case when v_o.order_status = 'delivered' and v_o.packed_at is not null and v_o.shipped_at is not null and v_o.delivered_at is not null
                          and v_o.invoice_number is not null and v_o.payment_status = 'paid'
                         then 'ok' else 'FAIL 23 order A dates, invoice, still paid: ' || v_o.order_status || ' / ' || coalesce(v_o.invoice_number, '-') || ' / ' || v_o.payment_status end;

  v_res := v_res || case when v_o.courier_name = 'Delhivery' and v_o.tracking_number = 'DL123456' and v_o.tracking_url = 'https://track.example/DL123456'
                          and exists (select 1 from public.order_events e where e.order_id = v_a and e.event_type = 'tracking_updated' and e.visibility = 'customer'
                                      and e.actor_type = 'staff' and e.actor_id = v_staff)
                         then 'ok' else 'FAIL 24 tracking saved with a customer event' end;

  select * into v_o from public.orders where id = v_d;
  v_res := v_res || case when v_o.order_status = 'cancelled' and v_o.cancellation_reason = 'customer asked on the phone' and v_o.requires_attention
                          and v_o.payment_status = 'paid'
                         then 'ok' else 'FAIL 25 paid order cancelled, flagged, still paid: ' || v_o.order_status || ' / ' || v_o.requires_attention::text || ' / ' || v_o.payment_status end;

  -- 26 the customer-visible events never carry the staff reason or the note; the staff events do
  select count(*) into v_n from public.order_events e
   where e.order_id in (v_a, v_d) and e.visibility = 'customer' and (e.reason in (v_note, 'customer asked on the phone') or e.metadata::text like '%secret%');
  v_res := v_res || case when v_n = 0
                          and exists (select 1 from public.order_events e where e.order_id = v_d and e.event_type = 'status_reason' and e.visibility = 'staff' and e.reason = 'customer asked on the phone')
                          and exists (select 1 from public.order_events e where e.order_id = v_a and e.event_type = 'internal_note' and e.visibility = 'staff' and e.reason = v_note and e.actor_id = v_staff)
                         then 'ok' else 'FAIL 26 staff reason and note stay staff-only (leaks: ' || v_n::text || ')' end;

  -- 27 the order history cannot be changed
  v_err := pg_temp.t10_try(format('update public.order_events set reason = ''x'' where order_id = %L::uuid', v_a));
  v_res := v_res || case when v_err is not null then 'ok' else 'FAIL 27 history edit refused' end;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t10$;

-- END OF FILE
