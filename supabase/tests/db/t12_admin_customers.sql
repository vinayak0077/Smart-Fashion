-- @path: supabase/tests/db/t12_admin_customers.sql
-- Smart Fashion | Phase 8-F | test t12: admin customers functions (permissions, list filters/search/sort/paging, one customer in full,
-- order count and lifetime value, edit name and phone, notes, status change rules, customers cannot change their own status,
-- no secrets exposed, history and audit rows).
-- Run in the Supabase SQL Editor AFTER migration 20261111000700_admin_customers_rpcs.sql.
-- Development project only. Needs one active staff member who may customers.manage (your Owner).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 32 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
-- GUESSES to check if it fails: that auth.users accepts the minimal insert below, that staff_members has display_name,
-- and that audit_log accepts the entity types profiles and customer_notes.

create or replace function pg_temp.t12_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

do $t12$
declare
  v_staff uuid;
  v_res   text[] := '{}';
  v_err   text;
  v_r     jsonb;
  v_rt    jsonb;
  v_ua    uuid := gen_random_uuid();
  v_ub    uuid := gen_random_uuid();
  v_uc    uuid := gen_random_uuid();
  v_oa    uuid;
  v_ob    uuid;
  v_note  text := 't12 secret staff note';
  v_fail  text;
  v_n     integer;
  v_p     record;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'customers.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with customers.manage';
  end if;

  -- fixtures (as the database owner): three customers A, B, C. The profile row may be created by the sign-up trigger.
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  values (v_ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't12-a@example.com', '', now(), now(), now()),
         (v_ub, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't12-b@example.com', '', now(), now(), now()),
         (v_uc, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't12-c@example.com', '', now(), now(), now());
  insert into public.profiles (id, full_name, phone, is_demo) values
    (v_ua, 'T12 Asha', '+919999900011', true),
    (v_ub, 'T12 Bela', null, true),
    (v_uc, 'T12 Chen', null, true)
  on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone, is_demo = true;

  -- A has two orders: delivered 100000 (1000 refunded) and one unpaid pending order that must not count.
  insert into public.orders (order_number, user_id, customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_status,
                             payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('ZZT12-A', v_ua, 'T12 Asha', 't12-a@example.com', '+919999900011', gen_random_uuid(), 'delivered', 'paid', 'online', 100000, 100000, '{"line1":"x"}', true)
  returning id into v_oa;
  insert into public.orders (order_number, user_id, customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_status,
                             payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('ZZT12-B', v_ua, 'T12 Asha', 't12-a@example.com', '+919999900011', gen_random_uuid(), 'pending_payment', 'unpaid', 'online', 50000, 50000, '{"line1":"x"}', true)
  returning id into v_ob;
  insert into public.payments (order_id, provider, status, amount_minor, paid_at, signature_verified_at, is_demo)
  values (v_oa, 'razorpay', 'paid', 100000, now(), now(), true);
  insert into public.refunds (order_id, amount_minor, status, processed_at, idempotency_key, is_demo)
  values (v_oa, 1000, 'processed', now(), gen_random_uuid(), true);
  insert into public.addresses (user_id, full_name, phone, line1, city, state, pincode, is_demo)
  values (v_ua, 'T12 Asha', '+919999900011', '1 Test Road', 'Delhi', 'Delhi', '110001', true);
  insert into public.support_requests (ticket_number, user_id, name, email, subject, idempotency_key, is_demo)
  values ('ZZT12-T1', v_ua, 'T12 Asha', 't12-a@example.com', 'T12 question', gen_random_uuid(), true);
  insert into public.account_deletion_requests (user_id, status, is_demo) values (v_ub, 'requested', true);

  -- ===== a person who is NOT staff (customer A) =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_ua, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t12_try('select public.admin_customers_list(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t12_try(format('select public.admin_customer_get(%L::uuid)', v_ub));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 non-staff get refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t12_try(format('select public.admin_customer_update_profile(%L::uuid, ''Hacker'', null)', v_ub));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 3 non-staff edit refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t12_try(format('select public.admin_customer_add_note(%L::uuid, ''hello'')', v_ub));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 4 non-staff note refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t12_try(format('select public.admin_customer_set_status_for(%L::uuid, %L::uuid, ''disabled'', ''trying it out'')', v_ua, v_ub));
  v_res := v_res || case when v_err like '%permission denied%' then 'ok' else 'FAIL 5 browser cannot call the status function: ' || coalesce(v_err, 'no error') end;
  -- 6 a customer cannot lift their own restriction from the browser
  v_err := pg_temp.t12_try(format('update public.profiles set account_status = ''restricted'' where id = %L::uuid', v_ua));
  v_res := v_res || case when v_err like 'FORBIDDEN%' or v_err like '%permission denied%' then 'ok' else 'FAIL 6 own status change refused: ' || coalesce(v_err, 'no error') end;
  -- 7 the history table is closed to the browser
  v_err := pg_temp.t12_try('select count(*) from public.customer_events');
  v_res := v_res || case when v_err like '%permission denied%' then 'ok' else 'FAIL 7 customer_events closed: ' || coalesce(v_err, 'no error') end;

  -- ===== staff with customers.manage =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- 8 list: search finds the 3 test customers; counts count them
  v_r := public.admin_customers_list('{"search":"t12"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 3 and (v_r -> 'counts' ->> 'all')::int = 3 then 'ok' else 'FAIL 8 list search: ' || v_r::text end;

  -- 9 filter has_orders = A only, no_orders = B and C
  v_r := public.admin_customers_list('{"search":"t12","filter":"has_orders"}'::jsonb);
  v_rt := public.admin_customers_list('{"search":"t12","filter":"no_orders"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 1 and v_r -> 'rows' -> 0 ->> 'email' = 't12-a@example.com' and (v_rt ->> 'total')::int = 2
                         then 'ok' else 'FAIL 9 filter has_orders / no_orders: ' || v_r::text end;

  -- 10 order count 1 (the unpaid pending order is not counted), lifetime value 100000 - 1000 = 99000
  v_res := v_res || case when (v_r -> 'rows' -> 0 ->> 'order_count')::int = 1 and (v_r -> 'rows' -> 0 ->> 'lifetime_value_minor')::bigint = 99000
                         then 'ok' else 'FAIL 10 order count and lifetime value: ' || v_r::text end;

  -- 11 filter deletion_requested = B; the open ticket shows on A
  v_r := public.admin_customers_list('{"search":"t12","filter":"deletion_requested"}'::jsonb);
  v_rt := public.admin_customers_list('{"search":"t12","filter":"has_orders"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 1 and v_r -> 'rows' -> 0 ->> 'email' = 't12-b@example.com'
                          and (v_rt -> 'rows' -> 0 ->> 'has_open_ticket')::boolean
                         then 'ok' else 'FAIL 11 deletion filter and open ticket: ' || v_r::text end;

  -- 12 sort by name, last first, and paging
  v_r := public.admin_customers_list('{"search":"t12","sort":"name","direction":"desc"}'::jsonb);
  v_rt := public.admin_customers_list('{"search":"t12","page":2,"page_size":1}'::jsonb);
  v_res := v_res || case when v_r -> 'rows' -> 0 ->> 'name' = 'T12 Chen' and (v_rt ->> 'total')::int = 3 and jsonb_array_length(v_rt -> 'rows') = 1
                         then 'ok' else 'FAIL 12 sort and paging: ' || v_r::text end;

  -- 13 one customer in full: address, order, ticket, no secrets
  v_r := public.admin_customer_get(v_ua);
  v_res := v_res || case when jsonb_array_length(v_r -> 'addresses') = 1 and jsonb_array_length(v_r -> 'orders') = 2
                          and jsonb_array_length(v_r -> 'tickets') = 1 and v_r -> 'customer' ->> 'email' = 't12-a@example.com'
                          and not (v_r -> 'customer' ? 'encrypted_password') and not (v_r::text like '%encrypted_password%')
                         then 'ok' else 'FAIL 13 get customer: ' || left(v_r::text, 300) end;

  -- 14 unknown customer
  v_err := pg_temp.t12_try(format('select public.admin_customer_get(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 14 unknown customer: ' || coalesce(v_err, 'no error') end;

  -- 15 edit name and phone: bad phone and empty name refused, good edit saved, same values change nothing
  v_err := pg_temp.t12_try(format('select public.admin_customer_update_profile(%L::uuid, ''T12 Asha'', ''abc'')', v_ua));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 15a bad phone refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t12_try(format('select public.admin_customer_update_profile(%L::uuid, ''   '', null)', v_ua));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 15b empty name refused: ' || coalesce(v_err, 'no error') end;
  v_r := public.admin_customer_update_profile(v_ub, 'T12 Bela Renamed', '+91 99999-00022');
  v_rt := public.admin_customer_update_profile(v_ub, 'T12 Bela Renamed', '+919999900022');
  v_res := v_res || case when (v_r ->> 'changed')::boolean and v_r ->> 'phone' = '+919999900022' and not (v_rt ->> 'changed')::boolean
                         then 'ok' else 'FAIL 16 edit saved, same values change nothing: ' || v_r::text || ' / ' || v_rt::text end;

  -- 17 notes: empty and too long refused, good one saved
  v_err := pg_temp.t12_try(format('select public.admin_customer_add_note(%L::uuid, ''   '')', v_ua));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 17a empty note refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t12_try(format('select public.admin_customer_add_note(%L::uuid, %L)', v_ua, repeat('x', 1001)));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 17b long note refused: ' || coalesce(v_err, 'no error') end;
  perform public.admin_customer_add_note(v_ua, v_note);

  -- 18 staff cannot call the status function from the browser (it is for the Edge Function only)
  v_err := pg_temp.t12_try(format('select public.admin_customer_set_status_for(%L::uuid, %L::uuid, ''disabled'', ''trying it out'')', v_staff, v_ub));
  v_res := v_res || case when v_err like '%permission denied%' then 'ok' else 'FAIL 18 status function closed to the browser: ' || coalesce(v_err, 'no error') end;

  -- ===== the status function as the Edge Function calls it (service role) =====
  execute 'reset role';
  execute 'set local role service_role';

  v_err := pg_temp.t12_try(format('select public.admin_customer_set_status_for(%L::uuid, %L::uuid, ''disabled'', null)', v_staff, v_ub));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 19 disable without reason refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t12_try(format('select public.admin_customer_set_status_for(%L::uuid, %L::uuid, ''disabled'', ''trying it out'')', v_staff, v_staff));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 20 own account refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t12_try(format('select public.admin_customer_set_status_for(%L::uuid, %L::uuid, ''disabled'', ''trying it out'')', v_ua, v_ub));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 21 a non-staff actor refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t12_try(format('select public.admin_customer_set_status_for(%L::uuid, %L::uuid, ''banana'', ''long enough'')', v_staff, v_ub));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 22 unknown status refused: ' || coalesce(v_err, 'no error') end;

  v_r := public.admin_customer_set_status_for(v_staff, v_ub, 'disabled', 'Repeated fake orders');
  v_rt := public.admin_customer_set_status_for(v_staff, v_ub, 'disabled', 'Repeated fake orders');
  v_res := v_res || case when (v_r ->> 'changed')::boolean and v_r ->> 'from_status' = 'active' and v_r ->> 'to_status' = 'disabled' and not (v_rt ->> 'changed')::boolean
                         then 'ok' else 'FAIL 23 disabled once, second call changes nothing: ' || v_r::text || ' / ' || v_rt::text end;

  v_r := public.admin_customer_set_status_for(v_staff, v_ub, 'active', null);
  v_res := v_res || case when (v_r ->> 'changed')::boolean and v_r ->> 'to_status' = 'active' then 'ok' else 'FAIL 24 re-activated without a reason: ' || v_r::text end;
  perform public.admin_customer_set_status_for(v_staff, v_uc, 'restricted', 'Chargeback under review');

  execute 'reset role';

  -- ===== checks on the stored rows (as the database owner) =====
  select * into v_p from public.profiles where id = v_ub;
  v_res := v_res || case when v_p.full_name = 'T12 Bela Renamed' and v_p.phone = '+919999900022' and v_p.account_status = 'active'
                          and v_p.status_reason is null and v_p.status_changed_by = v_staff
                         then 'ok' else 'FAIL 25 profile B stored: ' || v_p.full_name || ' / ' || v_p.account_status end;
  select * into v_p from public.profiles where id = v_uc;
  v_res := v_res || case when v_p.account_status = 'restricted' and v_p.status_reason = 'Chargeback under review' then 'ok' else 'FAIL 26 profile C restricted: ' || v_p.account_status end;

  -- 27 the filter counts the restricted account
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_r := public.admin_customers_list('{"search":"t12","filter":"restricted"}'::jsonb);
  execute 'reset role';
  v_res := v_res || case when (v_r ->> 'total')::int = 1 and (v_r -> 'counts' ->> 'restricted')::int = 1 then 'ok' else 'FAIL 27 restricted filter: ' || v_r::text end;

  -- 28 history: the note, the two status changes of B and the profile edit are all there, with the actor
  select count(*) into v_n from public.customer_events e where e.customer_id in (v_ua, v_ub, v_uc) and e.actor_id = v_staff;
  v_res := v_res || case when v_n = 5
                          and exists (select 1 from public.customer_events e where e.customer_id = v_ua and e.event_type = 'note' and e.reason = v_note)
                          and exists (select 1 from public.customer_events e where e.customer_id = v_ub and e.event_type = 'status_change' and e.to_status = 'disabled' and e.reason = 'Repeated fake orders')
                         then 'ok' else 'FAIL 28 history rows (found ' || v_n::text || ', expected 5)' end;

  -- 29 audit rows exist and hold no free text or contact details
  select count(*) into v_n from public.audit_log a
   where a.actor_id = v_staff and a.entity_type in ('profiles', 'customer_notes') and a.entity_id in (v_ua::text, v_ub::text, v_uc::text);
  v_res := v_res || case when v_n >= 5
                          and not exists (select 1 from public.audit_log a where a.entity_id in (v_ua::text, v_ub::text, v_uc::text)
                                           and (a.summary::text like '%secret%' or a.summary::text like '%Repeated fake%' or a.summary::text like '%99999%'))
                         then 'ok' else 'FAIL 29 audit rows (found ' || v_n::text || ') without free text' end;

  -- 30 the history cannot be changed
  v_err := pg_temp.t12_try(format('update public.customer_events set reason = ''x'' where customer_id = %L::uuid', v_ua));
  v_res := v_res || case when v_err is not null then 'ok' else 'FAIL 30 history edit refused' end;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t12$;

-- END OF FILE
