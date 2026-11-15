-- @path: supabase/tests/db/t18_admin_payments.sql
-- Smart Fashion | Phase 8-L | test t18: admin payments functions (permissions, list with filters / search / sort / paging,
-- one payment in full without the webhook payload, summary, Cash on Delivery reconcile, private notes, version check,
-- online payments cannot be changed by hand, audit rows).
-- Run in the Supabase SQL Editor AFTER migration 20261111001300_admin_payments_rpcs.sql.
-- Development project only. Needs one active staff member who may payments.reconcile (your Owner).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 34 CHECKS PASSED" (31 if the refund row cannot be inserted). If it starts with "FAILED", copy the WHOLE message to Claude.
-- NOTE: this whole file is ONE transaction, so now() never changes inside it. The "someone else saved first" check
-- therefore uses a version that is one microsecond too old.
-- GUESSES to check if it fails: that a test order can be inserted directly with order_status 'shipped', that audit_log gets
-- rows for the payments table, and (only if the refund row can be inserted with these columns) the refunds columns
-- order_id, payment_id, amount_minor, status, processed_at. If the refund row cannot be inserted, its 3 checks are skipped
-- and the final message says so.

create or replace function pg_temp.t18_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

create or replace function pg_temp.t18_rec(p_id uuid, p_outcome text, p_note text, p_ver bigint) returns text
language sql as $f$
  select pg_temp.t18_try(format('select public.admin_payment_reconcile(%L::uuid, %L, %L, null, %L::bigint)', p_id, p_outcome, p_note, p_ver))
$f$;

create or replace function pg_temp.t18_ver(p_id uuid) returns bigint
language sql as $f$
  select (public.admin_payment_get(p_id) -> 'payment' ->> 'version')::bigint
$f$;

do $t18$
declare
  v_staff uuid;
  v_non   uuid := gen_random_uuid();
  v_res   text[] := '{}';
  v_err   text;
  v_r     jsonb;
  v_r2    jsonb;
  v_o1    uuid := gen_random_uuid();
  v_o2    uuid := gen_random_uuid();
  v_o3    uuid := gen_random_uuid();
  v_o4    uuid := gen_random_uuid();
  v_p1    uuid := gen_random_uuid();  -- cod, order shipped, pending
  v_p2    uuid := gen_random_uuid();  -- cod, order confirmed, pending
  v_p3    uuid := gen_random_uuid();  -- razorpay, failed
  v_p4    uuid := gen_random_uuid();  -- razorpay, paid
  v_p5    uuid := gen_random_uuid();  -- cod, order shipped, pending
  v_ver   bigint;
  v_n     integer;
  v_refund boolean := true;
  v_skipped integer := 0;
  v_fail  text;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'payments.reconcile')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with payments.reconcile';
  end if;

  -- ===== test data (made as the database owner; undone at the end) =====
  insert into public.orders (id, order_number, customer_name, contact_email, contact_phone, idempotency_key, order_status,
                             payment_status, payment_method, subtotal_minor, total_minor, shipping_address)
  values
    (v_o1, 'ZZT18-A', 'ZZT18 Cod Shipped', 'zzt18a@example.com', '9999999991', gen_random_uuid(), 'shipped', 'pending', 'cod', 10000, 10000, '{}'::jsonb),
    (v_o2, 'ZZT18-B', 'ZZT18 Cod Confirmed', 'zzt18b@example.com', '9999999992', gen_random_uuid(), 'confirmed', 'pending', 'cod', 10000, 10000, '{}'::jsonb),
    (v_o3, 'ZZT18-C', 'ZZT18 Online', 'zzt18c@example.com', '9999999993', gen_random_uuid(), 'pending_payment', 'failed', 'online', 30000, 30000, '{}'::jsonb),
    (v_o4, 'ZZT18-D', 'ZZT18 Cod Shipped 2', 'zzt18d@example.com', '9999999994', gen_random_uuid(), 'shipped', 'pending', 'cod', 5000, 5000, '{}'::jsonb);

  insert into public.payments (id, order_id, provider, method, status, amount_minor, provider_order_id, provider_payment_id,
                               failure_code, failure_reason, paid_at, signature_verified_at)
  values
    (v_p1, v_o1, 'cod', 'cod', 'pending', 10000, null, null, null, null, null, null),
    (v_p2, v_o2, 'cod', 'cod', 'pending', 10000, null, null, null, null, null, null),
    (v_p3, v_o3, 'razorpay', 'card', 'failed', 20000, 'order_zzt18c', 'pay_zzt18failed', 'card_declined', 'Card declined by bank', null, null),
    (v_p4, v_o3, 'razorpay', 'upi', 'paid', 30000, 'order_zzt18c2', 'pay_zzt18paid', null, null, now(), now()),
    (v_p5, v_o4, 'cod', 'cod', 'pending', 5000, null, null, null, null, null, null);

  insert into public.payment_events (provider, provider_event_id, event_type, order_id, payment_id, payload, signature_valid, processing_status)
  values ('razorpay', 'evt_zzt18_1', 'payment.failed', v_o3, v_p3, '{"secret_marker":"ZZT18-RAW-PAYLOAD"}'::jsonb, true, 'processed');

  begin
    insert into public.refunds (order_id, payment_id, amount_minor, status, processed_at)
    values (v_o3, v_p4, 2000, 'processed', now());
  exception when others then
    v_refund := false;
  end;

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_non, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t18_try('select public.admin_payments_list(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t18_try(format('select public.admin_payment_get(%L::uuid)', v_p3));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 non-staff get refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t18_try('select public.admin_payments_summary(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 3 non-staff summary refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t18_rec(v_p1, 'collected', 'Cash received', 1);
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 4 non-staff reconcile refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t18_try(format('select public.admin_payment_add_note(%L::uuid, ''A note'', null)', v_p3));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 5 non-staff note refused: ' || coalesce(v_err, 'no error') end;

  -- ===== staff with payments.reconcile =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- 6 list with search: my 5 test payments, counts present, row has the expected fields
  v_r := public.admin_payments_list('{"search":"zzt18"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 5 and jsonb_array_length(v_r -> 'rows') = 5
                          and (v_r -> 'counts' ->> 'all') is not null and (v_r -> 'rows' -> 0 ->> 'version') is not null
                          and (v_r -> 'rows' -> 0 ->> 'order_number') is not null
                         then 'ok' else 'FAIL 6 list: ' || left(v_r::text, 300) end;

  -- 7 filters (each limited to the test payments with the search)
  v_res := v_res || case
    when (public.admin_payments_list('{"search":"zzt18","filter":"failed"}'::jsonb) ->> 'total')::int = 1
     and (public.admin_payments_list('{"search":"zzt18","filter":"paid"}'::jsonb) ->> 'total')::int = 1
     and (public.admin_payments_list('{"search":"zzt18","filter":"pending"}'::jsonb) ->> 'total')::int = 3
     and (public.admin_payments_list('{"search":"zzt18","filter":"cod"}'::jsonb) ->> 'total')::int = 3
     and (public.admin_payments_list('{"search":"zzt18","filter":"attention"}'::jsonb) ->> 'total')::int = 1
    then 'ok' else 'FAIL 7 filters failed / paid / pending / cod / attention' end;

  -- 8 an unknown filter or sort falls back (nothing breaks)
  v_r := public.admin_payments_list('{"search":"zzt18","filter":"nonsense","sort_by":"nonsense"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 5 then 'ok' else 'FAIL 8 unknown filter: ' || left(v_r::text, 200) end;

  -- 9 search by provider payment id and by customer name
  v_res := v_res || case
    when (public.admin_payments_list('{"search":"pay_zzt18failed"}'::jsonb) ->> 'total')::int = 1
     and (public.admin_payments_list('{"search":"ZZT18 Online"}'::jsonb) ->> 'total')::int = 2
    then 'ok' else 'FAIL 9 search by payment id and name' end;

  -- 10 sort by amount and paging
  v_r := public.admin_payments_list('{"search":"zzt18","sort_by":"amount_minor","sort_dir":"asc","page":1,"page_size":2}'::jsonb);
  v_r2 := public.admin_payments_list('{"search":"zzt18","sort_by":"amount_minor","sort_dir":"asc","page":3,"page_size":2}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 5 and jsonb_array_length(v_r -> 'rows') = 2
                          and (v_r -> 'rows' -> 0 ->> 'amount_minor')::bigint = 5000
                          and jsonb_array_length(v_r2 -> 'rows') = 1
                         then 'ok' else 'FAIL 10 sort and paging: ' || left(v_r::text, 200) end;

  -- 11 bad dates refused, good dates accepted
  v_err := pg_temp.t18_try('select public.admin_payments_list(''{"from":"not-a-date"}''::jsonb)');
  v_r := public.admin_payments_list(jsonb_build_object('search', 'zzt18', 'from', current_date::text, 'to', current_date::text));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' and (v_r ->> 'total')::int = 5 then 'ok'
                         else 'FAIL 11 dates: ' || coalesce(v_err, 'no error') || ' / ' || left(v_r::text, 120) end;

  -- 12 one payment in full: no raw webhook payload anywhere, events and order present
  v_r := public.admin_payment_get(v_p3);
  v_res := v_res || case when v_r -> 'payment' ->> 'status' = 'failed' and v_r -> 'order' ->> 'order_number' = 'ZZT18-C'
                          and jsonb_array_length(v_r -> 'events') = 1 and v_r::text not like '%ZZT18-RAW-PAYLOAD%'
                          and v_r::text not like '%"payload"%' and jsonb_array_length(v_r -> 'attempts') = 1
                         then 'ok' else 'FAIL 12 payment in full: ' || left(v_r::text, 300) end;

  -- 13 unknown payment
  v_err := pg_temp.t18_try(format('select public.admin_payment_get(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 13 unknown payment: ' || coalesce(v_err, 'no error') end;

  -- 14 summary (this range includes today; other data in your database can only make the numbers bigger)
  v_r := public.admin_payments_summary(jsonb_build_object('from', current_date::text, 'to', current_date::text));
  v_res := v_res || case when (v_r ->> 'online_collected_minor')::bigint >= 30000 and (v_r ->> 'failed_count')::int >= 1
                          and (v_r ->> 'payment_count')::int >= 5 and (v_r ->> 'pending_minor')::bigint >= 25000
                         then 'ok' else 'FAIL 14 summary: ' || v_r::text end;
  v_err := pg_temp.t18_try('select public.admin_payments_summary(''{"to":"oops"}''::jsonb)');
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 15 summary bad date refused: ' || coalesce(v_err, 'no error') end;

  -- ===== refund records (only if the test refund could be inserted) =====
  if v_refund then
    v_r := public.admin_payment_get(v_p4);
    v_res := v_res || case when (v_r -> 'payment' ->> 'refunded_minor')::bigint = 2000 and jsonb_array_length(v_r -> 'refunds') = 1
                           then 'ok' else 'FAIL 16 refund on payment: ' || left(v_r::text, 300) end;
    v_res := v_res || case when (public.admin_payments_list('{"search":"zzt18","filter":"refunded"}'::jsonb) ->> 'total')::int = 1
                           then 'ok' else 'FAIL 17 refunded filter' end;
    v_r := public.admin_payments_summary(jsonb_build_object('from', current_date::text, 'to', current_date::text));
    v_res := v_res || case when (v_r ->> 'refunded_minor')::bigint >= 2000 then 'ok' else 'FAIL 18 summary refunded: ' || v_r::text end;
  else
    v_skipped := 3;
  end if;

  -- ===== reconcile =====
  -- 19 online payments cannot be reconciled by hand
  v_ver := pg_temp.t18_ver(v_p3);
  v_err := pg_temp.t18_rec(v_p3, 'collected', 'Trying anyway', v_ver);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%Only Cash on Delivery%' then 'ok' else 'FAIL 19 online refused: ' || coalesce(v_err, 'no error') end;

  -- 20 cash cannot be collected before the order was shipped
  v_err := pg_temp.t18_rec(v_p2, 'collected', 'Too early', pg_temp.t18_ver(v_p2));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%shipped%' then 'ok' else 'FAIL 20 not shipped yet refused: ' || coalesce(v_err, 'no error') end;

  -- 21 short note, 22 bad outcome
  v_ver := pg_temp.t18_ver(v_p1);
  v_err := pg_temp.t18_rec(v_p1, 'collected', 'ab', v_ver);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 21 short note refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t18_rec(v_p1, 'paid_fully', 'Some note', v_ver);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 22 bad outcome refused: ' || coalesce(v_err, 'no error') end;

  -- 23 an out-of-date version is refused
  v_err := pg_temp.t18_rec(v_p1, 'collected', 'Cash received', v_ver - 1);
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' then 'ok' else 'FAIL 23 stale version refused: ' || coalesce(v_err, 'no error') end;

  -- 24 collected: payment paid, order paid
  v_r := public.admin_payment_reconcile(v_p1, 'collected', 'Cash received by courier', 'RCPT-1001', v_ver);
  v_res := v_res || case when v_r ->> 'status' = 'paid' and (v_r ->> 'changed')::boolean and (v_r ->> 'version') is not null
                          and exists (select 1 from public.payments p where p.id = v_p1 and p.status = 'paid' and p.paid_at is not null
                                      and p.reconciled_at is not null and p.reconciled_by = v_staff)
                          and exists (select 1 from public.orders o where o.id = v_o1 and o.payment_status = 'paid')
                         then 'ok' else 'FAIL 24 collected: ' || v_r::text end;

  -- 25 the same payment cannot be reconciled twice
  v_err := pg_temp.t18_rec(v_p1, 'not_collected', 'Second try', pg_temp.t18_ver(v_p1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%already reconciled%' then 'ok' else 'FAIL 25 twice refused: ' || coalesce(v_err, 'no error') end;

  -- 26 not collected: payment failed with a reason code, order failed
  v_r := public.admin_payment_reconcile(v_p5, 'not_collected', 'Customer refused the parcel', null, pg_temp.t18_ver(v_p5));
  v_res := v_res || case when v_r ->> 'status' = 'failed'
                          and exists (select 1 from public.payments p where p.id = v_p5 and p.status = 'failed' and p.failure_code = 'cod_not_collected')
                          and exists (select 1 from public.orders o where o.id = v_o4 and o.payment_status = 'failed')
                         then 'ok' else 'FAIL 26 not collected: ' || v_r::text end;

  -- 27 history shows the reconcile with its note and reference
  v_r := public.admin_payment_get(v_p1);
  v_res := v_res || case when jsonb_array_length(v_r -> 'history') = 1 and v_r -> 'history' -> 0 ->> 'event_type' = 'cod_collected'
                          and v_r -> 'history' -> 0 ->> 'reference' = 'RCPT-1001' and v_r -> 'payment' ->> 'status' = 'paid'
                         then 'ok' else 'FAIL 27 history: ' || left(v_r::text, 300) end;

  -- ===== private notes =====
  v_r := public.admin_payment_add_note(v_p3, 'Customer says the bank blocked it', 'TICKET-7');
  v_r2 := public.admin_payment_get(v_p3);
  v_res := v_res || case when (v_r ->> 'event_id') is not null and jsonb_array_length(v_r2 -> 'history') = 1
                          and v_r2 -> 'history' -> 0 ->> 'event_type' = 'payment_note'
                         then 'ok' else 'FAIL 28 add note: ' || v_r::text end;
  v_err := pg_temp.t18_try(format('select public.admin_payment_add_note(%L::uuid, ''x'', null)', v_p3));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 29 short note refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t18_try(format('select public.admin_payment_add_note(%L::uuid, ''A fine note'', null)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 30 note on unknown payment refused: ' || coalesce(v_err, 'no error') end;

  -- 31 online payments are untouched by all of the above
  v_res := v_res || case when exists (select 1 from public.payments p where p.id = v_p3 and p.status = 'failed')
                          and exists (select 1 from public.payments p where p.id = v_p4 and p.status = 'paid')
                         then 'ok' else 'FAIL 31 online payments changed' end;

  -- 32 the browser cannot change the payments table directly (an error, or no row changed)
  v_err := pg_temp.t18_try(format('update public.payments set status = ''paid'' where id = %L::uuid', v_p2));
  v_res := v_res || case when exists (select 1 from public.payments p where p.id = v_p2 and p.status = 'pending')
                         then 'ok' else 'FAIL 32 direct update must not work: ' || coalesce(v_err, 'no error') end;

  -- ===== audit rows (read as the database owner) =====
  execute 'reset role';
  select count(*) into v_n from public.audit_log a
   where a.entity_id in (v_p1::text, v_p5::text) and a.actor_id = v_staff;
  v_res := v_res || case when v_n >= 2 then 'ok' else 'FAIL 33 audit rows on payments (found ' || v_n::text || ', expected 2 or more)' end;
  select count(*) into v_n from public.order_events e
   where e.order_id in (v_o1, v_o4, v_o3) and e.event_type in ('cod_collected', 'cod_not_collected', 'payment_note') and e.actor_id = v_staff;
  v_res := v_res || case when v_n = 3 then 'ok' else 'FAIL 34 order event rows (found ' || v_n::text || ', expected 3)' end;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED%(this error is on purpose: it undoes the test data)', cardinality(v_res),
    case when v_skipped > 0 then format(' (%s refund checks SKIPPED: the test refund row could not be inserted) ', v_skipped) else ' ' end;
end;
$t18$;

-- END OF FILE
