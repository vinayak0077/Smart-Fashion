-- @path: supabase/tests/db/t11_admin_returns.sql
-- Smart Fashion | Phase 8-E | test t11: admin returns functions (permissions, list filters/search/sort/paging, one request in full,
-- review steps allowed and refused, "item received" with ONE restock per good item, refund begin/abort (no refund is ever created here),
-- staff notes and reasons hidden from customers, one email per status, history cannot be changed).
-- Run in the Supabase SQL Editor AFTER migration 20261111000600_admin_returns_rpcs.sql.
-- Development project only. Needs: one active staff member who holds BOTH returns.manage and refunds.manage (your Owner),
-- and at least one row in public.inventory (the demo seed has them).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 42 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
--   If you see "null value in column ..." while the test builds its rows, copy it to Claude too (my guess about a required column was wrong).

create or replace function pg_temp.t11_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

do $t11$
declare
  v_staff  uuid;
  v_var    uuid;
  v_res    text[] := '{}';
  v_err    text;
  v_r      jsonb;
  v_r2     jsonb;
  v_fail   text;
  v_n      integer;
  v_on0    integer;
  v_on1    integer;
  v_on2    integer;
  v_on3    integer;
  o1 uuid; o2 uuid;
  oi1 uuid; oi2 uuid; oi3 uuid;
  r1 uuid; r2 uuid; r3 uuid;
  ri1 uuid; ri2 uuid; ri3 uuid;
  v_note   text := 't11 secret staff note';
  v_close  text := 't11 staff closing reason';
  v_rec    record;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'returns.manage')
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'refunds.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with returns.manage and refunds.manage';
  end if;
  select i.variant_id into v_var from public.inventory i limit 1;
  if v_var is null then
    raise exception 'SKIPPED: public.inventory is empty (run the demo seed first)';
  end if;

  -- ===== fixtures (as the database owner) =====
  -- O1 online, paid, delivered. O2 cash on delivery.
  insert into public.orders (order_number, customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_status,
                             payment_method, subtotal_minor, total_minor, shipping_address, delivered_at, is_demo)
  values ('ZZT11-A', 'T11 Asha', 't11-a@example.com', '+919999910001', gen_random_uuid(), 'delivered', 'paid', 'online', 200000, 200000, '{"line1":"x"}', now(), true)
  returning id into o1;
  insert into public.orders (order_number, customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_status,
                             payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('ZZT11-B', 'T11 Bela', 't11-b@example.com', '+919999910002', gen_random_uuid(), 'confirmed', 'unpaid', 'cod', 100000, 100000, '{"line1":"x"}', true)
  returning id into o2;

  insert into public.order_items (order_id, variant_id, product_name, sku, color, size, unit_price_minor, quantity, line_subtotal_minor, is_demo)
  values (o1, v_var, 'T11 shirt', 'ZZ-T11-1', 'Navy', 'M', 100000, 2, 200000, true) returning id into oi1;
  insert into public.order_items (order_id, variant_id, product_name, sku, color, size, unit_price_minor, quantity, line_subtotal_minor, is_demo)
  values (o1, v_var, 'T11 shirt B', 'ZZ-T11-2', 'Navy', 'L', 100000, 1, 100000, true) returning id into oi2;
  insert into public.order_items (order_id, variant_id, product_name, sku, color, size, unit_price_minor, quantity, line_subtotal_minor, is_demo)
  values (o2, v_var, 'T11 shirt C', 'ZZ-T11-3', 'Navy', 'S', 100000, 1, 100000, true) returning id into oi3;

  -- R1 return, submitted (the main flow). R2 return, already approved (damaged item). R3 cancellation request on the COD order.
  insert into public.return_requests (order_id, request_type, status, reason_code, idempotency_key)
  values (o1, 'return', 'submitted', 'defective', gen_random_uuid()) returning id into r1;
  insert into public.return_requests (order_id, request_type, status, reason_code, idempotency_key)
  values (o1, 'return', 'approved', 'defective', gen_random_uuid()) returning id into r2;
  insert into public.return_requests (order_id, request_type, status, reason_code, idempotency_key)
  values (o2, 'cancellation', 'submitted', 'changed_mind', gen_random_uuid()) returning id into r3;
  insert into public.return_items (return_request_id, order_item_id, quantity) values (r1, oi1, 1) returning id into ri1;
  insert into public.return_items (return_request_id, order_item_id, quantity) values (r2, oi2, 1) returning id into ri2;
  insert into public.return_items (return_request_id, order_item_id, quantity) values (r3, oi3, 1) returning id into ri3;

  select i.on_hand into v_on0 from public.inventory i where i.variant_id = v_var;

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t11_try('select public.admin_returns_list(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t11_try(format('select public.admin_return_get(%L::uuid)', r1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 non-staff get refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t11_try(format('select public.admin_return_change_status(%L::uuid, ''under_review'')', r1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 3 non-staff status change refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t11_try(format('select public.admin_return_mark_received(%L::uuid, ''[]''::jsonb)', r2));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 4 non-staff item received refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t11_try(format('select public.admin_return_refund_begin(%L::uuid)', r2));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 5 non-staff refund begin refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t11_try(format('select public.admin_return_add_note(%L::uuid, ''hello'')', r1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 6 non-staff note refused: ' || coalesce(v_err, 'no error') end;

  -- ===== staff with returns.manage and refunds.manage =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- 7 list: search finds the 3 test requests; counts count them
  v_r := public.admin_returns_list('{"search":"zzt11"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 3 and (v_r -> 'counts' ->> 'all')::int = 3 then 'ok' else 'FAIL 7 list search: ' || v_r::text end;

  -- 8 filter by type
  v_r := public.admin_returns_list('{"search":"zzt11","type":"return"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 2 then 'ok' else 'FAIL 8 filter type return: ' || v_r::text end;

  -- 9 filter by status
  v_r := public.admin_returns_list('{"search":"zzt11","status":"submitted"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 2 and (v_r -> 'counts' ->> 'submitted')::int = 2 and (v_r -> 'counts' ->> 'approved')::int = 1
                         then 'ok' else 'FAIL 9 filter status submitted: ' || v_r::text end;

  -- 10 "open" covers submitted and approved
  v_r := public.admin_returns_list('{"search":"zzt11","status":"open"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 3 then 'ok' else 'FAIL 10 filter open: ' || v_r::text end;

  -- 11 amounts: R1 asks for 1 x 1000.00 rupees; sort by order number and paging
  v_r  := public.admin_returns_list('{"search":"zzt11","sort":"order_number","direction":"desc","page":2,"page_size":1}'::jsonb);
  v_r2 := public.admin_returns_list('{"search":"zzt11","type":"cancellation"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 3 and jsonb_array_length(v_r -> 'rows') = 1
                          and (v_r2 -> 'rows' -> 0 ->> 'requested_amount_minor')::bigint = 100000 and (v_r2 -> 'rows' -> 0 ->> 'item_count')::int = 1
                         then 'ok' else 'FAIL 11 paging and requested amount: ' || v_r::text || ' / ' || v_r2::text end;

  -- 12 one request in full, no secrets
  v_r := public.admin_return_get(r1);
  v_res := v_res || case when jsonb_array_length(v_r -> 'items') = 1 and not (v_r -> 'request' ? 'idempotency_key')
                          and v_r -> 'order' ->> 'order_number' = 'ZZT11-A' and (v_r -> 'items' -> 0 ->> 'unit_price_minor')::bigint = 100000
                         then 'ok' else 'FAIL 12 get return: ' || left(v_r::text, 300) end;

  -- 13 unknown request
  v_err := pg_temp.t11_try(format('select public.admin_return_get(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 13 unknown request: ' || coalesce(v_err, 'no error') end;

  -- 14 item received before approval is refused
  v_err := pg_temp.t11_try(format('select public.admin_return_mark_received(%L::uuid, %L::jsonb)', r1,
                           jsonb_build_array(jsonb_build_object('return_item_id', ri1, 'condition', 'good'))::text));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 14 received before approved refused: ' || coalesce(v_err, 'no error') end;

  -- 15 staff can never set refunded, 16 nor refund_processing, by a plain status change
  v_err := pg_temp.t11_try(format('select public.admin_return_change_status(%L::uuid, ''refunded'')', r1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 15 refunded by hand refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t11_try(format('select public.admin_return_change_status(%L::uuid, ''refund_processing'')', r1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 16 refund_processing by hand refused: ' || coalesce(v_err, 'no error') end;

  -- 17 rejecting needs a reason, 18 skipping a step is refused
  v_err := pg_temp.t11_try(format('select public.admin_return_change_status(%L::uuid, ''rejected'')', r1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 17 reject without reason refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t11_try(format('select public.admin_return_change_status(%L::uuid, ''approved'')', r1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 18 submitted to approved refused: ' || coalesce(v_err, 'no error') end;

  -- 19 R1: submitted -> under_review -> approved
  v_r  := public.admin_return_change_status(r1, 'under_review');
  v_r2 := public.admin_return_change_status(r1, 'approved');
  v_res := v_res || case when v_r ->> 'to_status' = 'under_review' and v_r2 ->> 'to_status' = 'approved' and v_r2 ->> 'from_status' = 'under_review'
                         then 'ok' else 'FAIL 19 review steps: ' || v_r::text || ' / ' || v_r2::text end;

  -- 20 a cancellation request has no item to receive (approve it first, then try)
  perform public.admin_return_change_status(r3, 'under_review');
  perform public.admin_return_change_status(r3, 'approved');
  v_err := pg_temp.t11_try(format('select public.admin_return_mark_received(%L::uuid, %L::jsonb)', r3,
                           jsonb_build_array(jsonb_build_object('return_item_id', ri3, 'condition', 'good'))::text));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 20 cancellation cannot be received: ' || coalesce(v_err, 'no error') end;

  -- 21 an empty list is refused, 22 an unknown condition is refused
  v_err := pg_temp.t11_try(format('select public.admin_return_mark_received(%L::uuid, ''[]''::jsonb)', r1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 21 empty condition list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t11_try(format('select public.admin_return_mark_received(%L::uuid, %L::jsonb)', r1,
                           jsonb_build_array(jsonb_build_object('return_item_id', ri1, 'condition', 'broken'))::text));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 22 unknown condition refused: ' || coalesce(v_err, 'no error') end;

  -- 23 R1 received in good condition: one restock
  v_r := public.admin_return_mark_received(r1, jsonb_build_array(jsonb_build_object('return_item_id', ri1, 'condition', 'good')));
  v_res := v_res || case when v_r ->> 'status' = 'item_received' and (v_r ->> 'restocked')::int = 1 and (v_r ->> 'not_restocked')::int = 0
                         then 'ok' else 'FAIL 23 received good: ' || v_r::text end;
  execute 'reset role';
  select i.on_hand into v_on1 from public.inventory i where i.variant_id = v_var;
  v_res := v_res || case when v_on1 = v_on0 + 1 then 'ok' else 'FAIL 24 stock grew by exactly 1: ' || v_on0::text || ' -> ' || v_on1::text end;
  execute 'set local role authenticated';

  -- 25 the same request cannot be received a second time
  v_err := pg_temp.t11_try(format('select public.admin_return_mark_received(%L::uuid, %L::jsonb)', r1,
                           jsonb_build_array(jsonb_build_object('return_item_id', ri1, 'condition', 'good'))::text));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 25 second receive refused: ' || coalesce(v_err, 'no error') end;
  execute 'reset role';

  -- 26 even calling the restock function again directly credits nothing more (the database index guards it)
  v_err := pg_temp.t11_try(format('select public.return_restock(%L::uuid, %L::uuid)', ri1, v_staff));
  select i.on_hand into v_on2 from public.inventory i where i.variant_id = v_var;
  v_res := v_res || case when v_on2 = v_on1 then 'ok' else 'FAIL 26 no second credit: ' || v_on1::text || ' -> ' || v_on2::text || ' (' || coalesce(v_err, 'no error') || ')' end;
  select count(*) into v_n from public.inventory_movements m where m.reference_id::text = ri1::text and m.delta > 0;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 27 exactly one stock credit row for the item: ' || v_n::text end;
  execute 'set local role authenticated';

  -- 28 R2 received damaged: marked received, NOT restocked
  v_r := public.admin_return_mark_received(r2, jsonb_build_array(jsonb_build_object('return_item_id', ri2, 'condition', 'damaged')));
  v_res := v_res || case when v_r ->> 'status' = 'item_received' and (v_r ->> 'restocked')::int = 0 and (v_r ->> 'not_restocked')::int = 1
                         then 'ok' else 'FAIL 28 received damaged: ' || v_r::text end;
  execute 'reset role';
  select i.on_hand into v_on3 from public.inventory i where i.variant_id = v_var;
  v_res := v_res || case when v_on3 = v_on2 then 'ok' else 'FAIL 29 damaged item not restocked: ' || v_on2::text || ' -> ' || v_on3::text end;
  execute 'set local role authenticated';

  -- 30 a cash on delivery order cannot be refunded here
  v_err := pg_temp.t11_try(format('select public.admin_return_refund_begin(%L::uuid)', r3));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 30 cod refund begin refused: ' || coalesce(v_err, 'no error') end;

  -- 31 refund begin on the paid online order: status moves, no refund is created; repeating changes nothing more
  v_r  := public.admin_return_refund_begin(r1);
  v_r2 := public.admin_return_refund_begin(r1);
  v_res := v_res || case when v_r ->> 'status' = 'refund_processing' and v_r ->> 'previous_status' = 'item_received'
                          and v_r2 ->> 'status' = 'refund_processing' and v_r2 ->> 'previous_status' = 'refund_processing'
                         then 'ok' else 'FAIL 31 refund begin: ' || v_r::text || ' / ' || v_r2::text end;
  execute 'reset role';
  select count(*) into v_n from public.order_events e where e.order_id = o1 and e.event_type = 'return_refund_begin' and e.metadata ->> 'return_request_id' = r1::text;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 32 refund begin recorded once: ' || v_n::text end;
  execute 'set local role authenticated';

  -- 33 abort (no refund was started) goes back to item received; a second abort changes nothing
  v_r  := public.admin_return_refund_abort(r1);
  v_r2 := public.admin_return_refund_abort(r1);
  v_res := v_res || case when (v_r ->> 'reverted')::boolean and v_r ->> 'status' = 'item_received'
                          and not (v_r2 ->> 'reverted')::boolean and v_r2 ->> 'status' = 'item_received'
                         then 'ok' else 'FAIL 33 refund abort: ' || v_r::text || ' / ' || v_r2::text end;

  -- 34 closing with a staff reason; 35 notes: good one saved, empty and too long refused
  v_r := public.admin_return_change_status(r3, 'closed', v_close);
  v_res := v_res || case when v_r ->> 'to_status' = 'closed' then 'ok' else 'FAIL 34 close with reason: ' || v_r::text end;
  v_r := public.admin_return_add_note(r1, v_note);
  v_res := v_res || case when v_r ->> 'return_id' = r1::text and (v_r ->> 'event_id') is not null then 'ok' else 'FAIL 35 note saved: ' || v_r::text end;
  v_err := pg_temp.t11_try(format('select public.admin_return_add_note(%L::uuid, ''   '')', r1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 36 empty note refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t11_try(format('select public.admin_return_add_note(%L::uuid, %L)', r1, repeat('x', 1001)));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 37 long note refused: ' || coalesce(v_err, 'no error') end;

  execute 'reset role';

  -- ===== checks on the stored rows (as the database owner) =====
  -- 38 stored state of R1
  select * into v_rec from public.return_requests where id = r1;
  v_res := v_res || case when v_rec.status = 'item_received' and v_rec.reviewed_by = v_staff
                          and exists (select 1 from public.return_items x where x.id = ri1 and x.item_condition = 'good' and x.received_at is not null and x.restocked_at is not null)
                         then 'ok' else 'FAIL 38 stored R1: ' || v_rec.status end;

  -- 39 staff reasons and notes never appear in customer-visible events; the staff-only events hold them
  select count(*) into v_n from public.order_events e
   where e.order_id in (o1, o2) and e.visibility = 'customer' and (e.reason in (v_note, v_close) or e.metadata::text like '%secret%');
  v_res := v_res || case when v_n = 0
                          and exists (select 1 from public.order_events e where e.order_id = o2 and e.event_type = 'return_decision' and e.visibility = 'staff' and e.reason = v_close and e.actor_id = v_staff)
                          and exists (select 1 from public.order_events e where e.order_id = o1 and e.event_type = 'return_note' and e.visibility = 'staff' and e.reason = v_note and e.actor_id = v_staff)
                         then 'ok' else 'FAIL 39 staff text stays staff-only (leaks: ' || v_n::text || ')' end;

  -- 40 one customer email per status, with no staff text
  select count(*) into v_n from public.email_outbox x where x.dedupe_key = 'return_update:' || r1::text || ':approved' and x.template = 'return_update' and x.payload ->> 'note' = '';
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 40 one approved email without staff text: ' || v_n::text end;

  -- 41 no refund was created and the order is still paid
  select count(*) into v_n from public.refunds f where f.order_id in (o1, o2);
  v_res := v_res || case when v_n = 0 and (select o.payment_status from public.orders o where o.id = o1) = 'paid' then 'ok' else 'FAIL 41 no refund made, order still paid: ' || v_n::text end;

  -- 42 the order history cannot be changed
  v_err := pg_temp.t11_try(format('update public.order_events set reason = ''x'' where order_id = %L::uuid', o1));
  v_res := v_res || case when v_err is not null then 'ok' else 'FAIL 42 history edit refused' end;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t11$;

-- END OF FILE
