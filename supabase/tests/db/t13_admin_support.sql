-- @path: supabase/tests/db/t13_admin_support.sql
-- Smart Fashion | Phase 8-G | test t13: admin support inbox functions (permissions, list filters/search/sort/paging, one request in full,
-- assign, priority, status moves, private notes stay private, staff reply with and without email, email status, audit rows).
-- Run in the Supabase SQL Editor AFTER migration 20261111000800_admin_support_rpcs.sql.
-- Development project only. Needs one active staff member who may support.manage (your Owner).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 33 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
-- GUESSES to check if it fails: that audit_log accepts the entity types support_requests and support_notes, that a customer can
-- read support_messages through RLS (check 31 counts rows that must be zero), and that email_outbox accepts the template support_reply.

create or replace function pg_temp.t13_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

do $t13$
declare
  v_staff uuid;
  v_res   text[] := '{}';
  v_err   text;
  v_r     jsonb;
  v_rt    jsonb;
  v_ua    uuid := gen_random_uuid();
  v_t1    uuid;
  v_t2    uuid;
  v_t3    uuid;
  v_msg   uuid;
  v_lm    timestamptz;
  v_lm2   timestamptz;
  v_fail  text;
  v_n     integer;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'support.manage')
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'support.view')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with support.view and support.manage';
  end if;

  -- fixtures (as the database owner): customer A (not staff) and three requests: T1 open/normal (A), T2 guest pending_staff/high/payment, T3 closed/low.
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
  values (v_ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zzt13-a@example.com', '', now(), now(), now());
  insert into public.profiles (id, full_name, is_demo) values (v_ua, 'ZZT13 Asha', true)
  on conflict (id) do update set full_name = excluded.full_name, is_demo = true;

  insert into public.support_requests (ticket_number, user_id, name, email, subject, category, status, priority, idempotency_key, is_demo)
  values ('ZZT13-T1', v_ua, 'ZZT13 Asha', 'zzt13-a@example.com', 'ZZT13 where is my order', 'order', 'open', 'normal', gen_random_uuid(), true)
  returning id into v_t1;
  insert into public.support_requests (ticket_number, user_id, name, email, subject, category, status, priority, idempotency_key, is_demo)
  values ('ZZT13-T2', null, 'ZZT13 Guest', 'zzt13-g@example.com', 'ZZT13 payment taken twice', 'payment', 'pending_staff', 'high', gen_random_uuid(), true)
  returning id into v_t2;
  insert into public.support_requests (ticket_number, user_id, name, email, subject, category, status, priority, idempotency_key, is_demo)
  values ('ZZT13-T3', v_ua, 'ZZT13 Asha', 'zzt13-a@example.com', 'ZZT13 old question', 'general', 'closed', 'low', gen_random_uuid(), true)
  returning id into v_t3;
  insert into public.support_messages (request_id, author_type, author_id, body, is_demo) values
    (v_t1, 'customer', v_ua, 'ZZT13 first message', true),
    (v_t2, 'customer', null, 'ZZT13 guest message', true);

  -- ===== a person who is NOT staff (customer A) =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_ua, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t13_try('select public.admin_support_list(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t13_try(format('select public.admin_support_get(%L::uuid)', v_t1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 non-staff get refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t13_try(format('select public.admin_support_assign(%L::uuid, %L::uuid)', v_t1, v_ua));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 3 non-staff assign refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t13_try(format('select public.admin_support_set_priority(%L::uuid, ''high'')', v_t1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 4 non-staff priority refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t13_try(format('select public.admin_support_set_status(%L::uuid, ''closed'')', v_t1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 5 non-staff status refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t13_try(format('select public.admin_support_add_note(%L::uuid, ''hello'')', v_t1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 6 non-staff note refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t13_try(format('select public.admin_support_reply_for(%L::uuid, %L::uuid, ''hello there'', true)', v_ua, v_t1));
  v_res := v_res || case when v_err like '%permission denied%' then 'ok' else 'FAIL 7 browser cannot call the reply function: ' || coalesce(v_err, 'no error') end;

  -- ===== staff with support.view and support.manage =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- 8 list: search finds the 3 test requests; counts count them (unresolved = T1 + T2, closed = T3)
  v_r := public.admin_support_list('{"search":"zzt13"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 3 and (v_r -> 'counts' ->> 'all')::int = 3 and (v_r -> 'counts' ->> 'unresolved')::int = 2
                          and (v_r -> 'counts' ->> 'closed')::int = 1
                         then 'ok' else 'FAIL 8 list search and counts: ' || v_r::text end;

  -- 9 filters: pending_staff = T2 only; unassigned ignores the closed request (T1 + T2)
  v_r := public.admin_support_list('{"search":"zzt13","filter":"pending_staff"}'::jsonb);
  v_rt := public.admin_support_list('{"search":"zzt13","filter":"unassigned"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 1 and v_r -> 'rows' -> 0 ->> 'ticket_number' = 'ZZT13-T2' and (v_rt ->> 'total')::int = 2
                         then 'ok' else 'FAIL 9 status and unassigned filters: ' || v_r::text end;

  -- 10 category filter
  v_r := public.admin_support_list('{"search":"zzt13","category":"payment"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 1 and v_r -> 'rows' -> 0 ->> 'ticket_number' = 'ZZT13-T2'
                         then 'ok' else 'FAIL 10 category filter: ' || v_r::text end;

  -- 11 sort by priority (high first) and paging
  v_r := public.admin_support_list('{"search":"zzt13","sort":"priority","direction":"desc"}'::jsonb);
  v_rt := public.admin_support_list('{"search":"zzt13","page":2,"page_size":1}'::jsonb);
  v_res := v_res || case when v_r -> 'rows' -> 0 ->> 'ticket_number' = 'ZZT13-T2' and v_r -> 'rows' -> 2 ->> 'ticket_number' = 'ZZT13-T3'
                          and (v_rt ->> 'total')::int = 3 and jsonb_array_length(v_rt -> 'rows') = 1
                         then 'ok' else 'FAIL 11 sort and paging: ' || v_r::text end;

  -- 12 row fields: guest flag and message count
  v_r := public.admin_support_list('{"search":"zzt13","filter":"pending_staff"}'::jsonb);
  v_res := v_res || case when (v_r -> 'rows' -> 0 ->> 'is_guest')::boolean and (v_r -> 'rows' -> 0 ->> 'message_count')::int = 1
                         then 'ok' else 'FAIL 12 guest flag and message count: ' || v_r::text end;

  -- 13 one request in full: message, no assignee yet, the staff member is on the assignee list
  v_r := public.admin_support_get(v_t1);
  v_res := v_res || case when v_r -> 'request' ->> 'ticket_number' = 'ZZT13-T1' and jsonb_array_length(v_r -> 'messages') = 1
                          and (v_r -> 'request' ->> 'assigned_to') is null
                          and exists (select 1 from jsonb_array_elements(v_r -> 'assignees') a where a ->> 'id' = v_staff::text)
                         then 'ok' else 'FAIL 13 get request: ' || left(v_r::text, 300) end;

  -- 14 unknown request
  v_err := pg_temp.t13_try(format('select public.admin_support_get(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 14 unknown request: ' || coalesce(v_err, 'no error') end;

  -- 15 assign: saved, same again changes nothing, "mine" filter finds it
  v_r := public.admin_support_assign(v_t1, v_staff);
  v_rt := public.admin_support_assign(v_t1, v_staff);
  v_res := v_res || case when (v_r ->> 'changed')::boolean and not (v_rt ->> 'changed')::boolean then 'ok' else 'FAIL 15 assign: ' || v_r::text end;
  v_r := public.admin_support_list('{"search":"zzt13","filter":"mine"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 1 and v_r -> 'rows' -> 0 ->> 'ticket_number' = 'ZZT13-T1' and (v_r -> 'rows' -> 0 ->> 'assignee_name') is not null
                         then 'ok' else 'FAIL 16 mine filter: ' || v_r::text end;

  -- 17 assigning a person who is not staff is refused; unassign works
  v_err := pg_temp.t13_try(format('select public.admin_support_assign(%L::uuid, %L::uuid)', v_t1, v_ua));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 17 non-staff assignee refused: ' || coalesce(v_err, 'no error') end;
  v_r := public.admin_support_assign(v_t1, null);
  v_res := v_res || case when (v_r ->> 'changed')::boolean and (v_r ->> 'assigned_to') is null then 'ok' else 'FAIL 18 unassign: ' || v_r::text end;

  -- 19 priority: unknown word refused, change saved, same again changes nothing
  v_err := pg_temp.t13_try(format('select public.admin_support_set_priority(%L::uuid, ''urgent'')', v_t1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 19 bad priority refused: ' || coalesce(v_err, 'no error') end;
  v_r := public.admin_support_set_priority(v_t1, 'high');
  v_rt := public.admin_support_set_priority(v_t1, 'high');
  v_res := v_res || case when (v_r ->> 'changed')::boolean and not (v_rt ->> 'changed')::boolean then 'ok' else 'FAIL 20 priority: ' || v_r::text end;

  -- 21 status: closed -> resolved refused; open -> waiting for customer -> open refused -> resolved -> open allowed
  v_err := pg_temp.t13_try(format('select public.admin_support_set_status(%L::uuid, ''resolved'')', v_t3));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 21 closed to resolved refused: ' || coalesce(v_err, 'no error') end;
  v_r := public.admin_support_set_status(v_t1, 'pending_customer');
  v_err := pg_temp.t13_try(format('select public.admin_support_set_status(%L::uuid, ''open'')', v_t1));
  v_res := v_res || case when (v_r ->> 'to_status') = 'pending_customer' and v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 22 pending_customer to open refused: ' || coalesce(v_err, 'no error') end;
  perform public.admin_support_set_status(v_t1, 'resolved');
  v_r := public.admin_support_set_status(v_t1, 'open');
  v_res := v_res || case when (v_r ->> 'from_status') = 'resolved' and (v_r ->> 'to_status') = 'open' then 'ok' else 'FAIL 23 reopen: ' || v_r::text end;
  -- a closed request can be reopened
  v_r := public.admin_support_set_status(v_t3, 'open');
  v_res := v_res || case when (v_r ->> 'to_status') = 'open' then 'ok' else 'FAIL 24 reopen closed: ' || v_r::text end;
  perform public.admin_support_set_status(v_t3, 'closed');

  -- 25 private note: empty refused; saved as internal; status and last_message_at untouched
  select r.last_message_at into v_lm from public.support_requests r where r.id = v_t1;
  v_err := pg_temp.t13_try(format('select public.admin_support_add_note(%L::uuid, ''   '')', v_t1));
  v_r := public.admin_support_add_note(v_t1, 'zzt13 secret private note');
  select r.last_message_at into v_lm2 from public.support_requests r where r.id = v_t1;
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' and (v_r ->> 'message_id') is not null and v_lm = v_lm2
                          and exists (select 1 from public.support_messages m where m.request_id = v_t1 and m.is_internal and m.author_type = 'staff'
                                       and m.author_id = v_staff and m.body = 'zzt13 secret private note')
                         then 'ok' else 'FAIL 25 private note: ' || coalesce(v_err, 'no error') || ' ' || v_r::text end;

  -- 26 the details show the note marked internal
  v_r := public.admin_support_get(v_t1);
  v_res := v_res || case when jsonb_array_length(v_r -> 'messages') = 2
                          and exists (select 1 from jsonb_array_elements(v_r -> 'messages') m where (m ->> 'is_internal')::boolean and m ->> 'body' = 'zzt13 secret private note')
                         then 'ok' else 'FAIL 26 note in details: ' || left(v_r::text, 300) end;

  -- ===== the reply function (service role only; run here as the database owner) =====
  execute 'reset role';

  -- 27 reply with email ready: saved, status waiting for customer, ONE outbox row with the support_reply template
  v_r := public.admin_support_reply_for(v_staff, v_t1, 'zzt13 reply text', true);
  v_msg := (v_r ->> 'message_id')::uuid;
  select count(*) into v_n from public.email_outbox e where e.dedupe_key = 'support_reply:' || v_msg::text and e.template = 'support_reply'
     and e.to_email = 'zzt13-a@example.com' and e.status = 'queued' and e.payload ->> 'ticket_number' = 'ZZT13-T1';
  v_res := v_res || case when v_r ->> 'email_status' = 'queued' and v_r ->> 'status' = 'pending_customer' and v_n = 1
                          and exists (select 1 from public.support_requests r where r.id = v_t1 and r.status = 'pending_customer')
                         then 'ok' else 'FAIL 27 reply with email: ' || v_r::text || ' outbox rows ' || v_n::text end;

  -- 28 reply with email NOT ready (guest): saved as not_sent, NO outbox row
  v_r := public.admin_support_reply_for(v_staff, v_t2, 'zzt13 guest reply', false);
  select count(*) into v_n from public.email_outbox e where e.dedupe_key = 'support_reply:' || (v_r ->> 'message_id');
  v_res := v_res || case when v_r ->> 'email_status' = 'not_sent' and v_n = 0
                          and exists (select 1 from public.support_messages m where m.id = (v_r ->> 'message_id')::uuid and m.email_status = 'not_sent' and not m.is_internal)
                         then 'ok' else 'FAIL 28 reply without email: ' || v_r::text end;

  -- 29 refused replies: closed request, too short, and an actor who is not staff
  v_err := pg_temp.t13_try(format('select public.admin_support_reply_for(%L::uuid, %L::uuid, ''hello there'', true)', v_staff, v_t3));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 29 reply to closed refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t13_try(format('select public.admin_support_reply_for(%L::uuid, %L::uuid, ''x'', true)', v_staff, v_t1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 30 short reply refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t13_try(format('select public.admin_support_reply_for(%L::uuid, %L::uuid, ''hello there'', true)', v_ua, v_t1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 31 non-staff actor refused: ' || coalesce(v_err, 'no error') end;

  -- 32 the details show the real email state: queued, then sent once the worker marks the outbox row sent
  v_r := public.admin_support_get(v_t1);
  select m ->> 'email_status' into v_err from jsonb_array_elements(v_r -> 'messages') m where m ->> 'id' = v_msg::text;
  update public.email_outbox set status = 'sent', sent_at = now() where dedupe_key = 'support_reply:' || v_msg::text;
  v_rt := public.admin_support_get(v_t1);
  v_res := v_res || case when v_err = 'queued'
                          and exists (select 1 from jsonb_array_elements(v_rt -> 'messages') m where m ->> 'id' = v_msg::text and m ->> 'email_status' = 'sent')
                         then 'ok' else 'FAIL 32 email status in details (was ' || coalesce(v_err, 'null') || ')' end;

  -- 33 a customer cannot read internal notes (as customer A, through the normal table rules)
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_ua, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t13_try('select count(*) from public.support_messages where is_internal');
  select count(*) into v_n from public.support_messages where is_internal;
  execute 'reset role';
  v_res := v_res || case when v_n = 0 then 'ok' else 'FAIL 33 customer can see ' || v_n::text || ' internal notes' end;

  -- audit rows exist and hold no free text or contact details (only reported when it fails, so a pass stays at 33 checks)
  select count(*) into v_n from public.audit_log a
   where a.actor_id = v_staff and a.entity_type in ('support_requests', 'support_notes') and a.entity_id in (v_t1::text, v_t2::text, v_t3::text);
  if not (v_n >= 8
          and not exists (select 1 from public.audit_log a where a.entity_id in (v_t1::text, v_t2::text, v_t3::text)
                           and (a.summary::text like '%zzt13%' or a.summary::text like '%secret%' or a.summary::text like '%example.com%'))) then
    v_res := v_res || ('FAIL 34 audit rows (found ' || v_n::text || ') without free text');
  end if;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t13$;

-- END OF FILE
