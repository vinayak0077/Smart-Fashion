-- @path: supabase/tests/db/t15_admin_reviews.sql
-- Smart Fashion | Phase 8-I | test t15: admin review moderation functions (permissions, list with counts / filters / search / sort /
-- paging, one review in full, approve / hide / reject / send back, refused moves, reason rules, the version check, private note,
-- the product rating cache follows APPROVED reviews only, audit rows).
-- Run in the Supabase SQL Editor AFTER migration 20261111001000_admin_reviews_rpcs.sql.
-- Development project only. Needs one active staff member who may reviews.moderate (your Owner), plus at least one product,
-- one customer profile and one order item (place one test order if you have none).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 32 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
-- GUESSES to check if it fails: that public.products has rating_count, that public.audit_log has entity_id and actor_id,
-- that the touch trigger on reviews does not break inserts, and that a customer profile may have a review on any product
-- (the test makes three reviews with titles starting "zzt15" and undoes them).

create or replace function pg_temp.t15_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

create or replace function pg_temp.t15_move(p_id uuid, p_to text, p_reason text, p_ver bigint) returns text
language plpgsql as $f$
begin
  return pg_temp.t15_try(format('select public.admin_review_moderate(%L::uuid, %L, %L, %L::bigint)', p_id, p_to, p_reason, p_ver));
end;
$f$;

create or replace function pg_temp.t15_note(p_id uuid, p_note text, p_ver bigint) returns text
language plpgsql as $f$
begin
  return pg_temp.t15_try(format('select public.admin_review_add_note(%L::uuid, %L, %L::bigint)', p_id, p_note, p_ver));
end;
$f$;

do $t15$
declare
  v_staff uuid;
  v_non   uuid := gen_random_uuid();
  v_res   text[] := '{}';
  v_err   text;
  v_r     jsonb;
  v_r2    jsonb;
  v_oi    uuid;
  v_u     uuid;
  v_p     uuid;
  v_a     uuid;
  v_b     uuid;
  v_c     uuid;
  v_pa    uuid;
  v_pb    uuid;
  v_base  integer;
  v_cnt   integer;
  v_true  integer;
  v_ver   bigint;
  v_n     integer;
  v_fail  text;
  i       integer;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'reviews.moderate')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with reviews.moderate';
  end if;

  -- ===== test data (as the database owner): three pending reviews =====
  select oi.id into v_oi from public.order_items oi limit 1;
  if v_oi is null then
    raise exception 'SKIPPED: no order item exists yet; place one test order and run this file again';
  end if;
  for i in 1..3 loop
    select pr.id, p.id into v_u, v_p
    from public.profiles pr cross join public.products p
    where not exists (select 1 from public.reviews r where r.product_id = p.id and r.user_id = pr.id)
    order by p.id, pr.id limit 1;
    if v_u is null then
      raise exception 'SKIPPED: no free customer/product pair for a test review';
    end if;
    insert into public.reviews (product_id, user_id, order_item_id, rating, title, body, status, idempotency_key)
    values (v_p, v_u, v_oi, case i when 1 then 5 when 2 then 1 else 2 end,
            case i when 1 then 'zzt15 A' when 2 then 'zzt15 B' else 'zzt15 C' end,
            'zzt15 review text number ' || i::text, 'pending', gen_random_uuid())
    returning id into v_a;
    if i = 2 then v_b := v_a; end if;
    if i = 3 then v_c := v_a; end if;
    if i = 1 then v_pa := v_p; end if;
    if i = 2 then v_pb := v_p; end if;
  end loop;
  select r.id into v_a from public.reviews r where r.title = 'zzt15 A' limit 1;
  select r.id into v_b from public.reviews r where r.title = 'zzt15 B' limit 1;
  select r.id into v_c from public.reviews r where r.title = 'zzt15 C' limit 1;
  select r.product_id into v_pa from public.reviews r where r.id = v_a;
  select r.product_id into v_pb from public.reviews r where r.id = v_b;
  select count(*) into v_base from public.reviews r where r.product_id = v_pa and r.status = 'approved';

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_non, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t15_try('select public.admin_reviews_list(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t15_try(format('select public.admin_review_get(%L::uuid)', v_a));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 non-staff get refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t15_move(v_a, 'approved', null, null);
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 3 non-staff moderate refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t15_note(v_a, 'a private note', null);
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 4 non-staff note refused: ' || coalesce(v_err, 'no error') end;

  -- ===== staff with reviews.moderate =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- 5 list: search finds the 3 test reviews; counts hold them
  v_r := public.admin_reviews_list('{"search":"zzt15"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 3 and (v_r -> 'counts' ->> 'all')::int >= 3 and (v_r -> 'counts' ->> 'pending')::int >= 3
                         then 'ok' else 'FAIL 5 list search and counts: ' || left(v_r::text, 300) end;

  -- 6 filters
  v_r := public.admin_reviews_list('{"search":"zzt15","filter":"low_rating"}'::jsonb);
  v_r2 := public.admin_reviews_list('{"search":"zzt15","filter":"approved"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 2 and (v_r2 ->> 'total')::int = 0
                         then 'ok' else 'FAIL 6 low_rating and approved filters: ' || left(v_r::text, 200) end;
  v_r := public.admin_reviews_list('{"search":"zzt15","filter":"pending"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 3 then 'ok' else 'FAIL 7 pending filter: ' || left(v_r::text, 200) end;

  -- 8 sort by rating and paging
  v_r := public.admin_reviews_list('{"search":"zzt15","sort":"rating","direction":"asc"}'::jsonb);
  v_r2 := public.admin_reviews_list('{"search":"zzt15","sort":"rating","direction":"asc","page":2,"page_size":1}'::jsonb);
  v_res := v_res || case when v_r -> 'rows' -> 0 ->> 'title' = 'zzt15 B' and v_r -> 'rows' -> 2 ->> 'title' = 'zzt15 A'
                          and (v_r2 ->> 'total')::int = 3 and jsonb_array_length(v_r2 -> 'rows') = 1 and v_r2 -> 'rows' -> 0 ->> 'title' = 'zzt15 C'
                         then 'ok' else 'FAIL 8 sort and paging: ' || left(v_r::text, 200) end;

  -- 9 an unknown filter falls back to all; a row has a customer name, text and a version, and never an email
  v_r := public.admin_reviews_list('{"search":"zzt15","filter":"bogus"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 3
                          and (v_r -> 'rows' -> 0 ->> 'customer_name') is not null and (v_r -> 'rows' -> 0 ->> 'body') is not null
                          and (v_r -> 'rows' -> 0 ->> 'version') is not null and not (v_r -> 'rows' -> 0 ? 'email')
                         then 'ok' else 'FAIL 9 filter fallback and row fields: ' || left(v_r::text, 300) end;

  -- 10 one review in full; 11 unknown review
  v_r := public.admin_review_get(v_a);
  v_res := v_res || case when v_r -> 'review' ->> 'id' = v_a::text and v_r -> 'review' ->> 'status' = 'pending'
                          and (v_r -> 'review' ->> 'version') is not null and (v_r ->> 'product') is not null
                         then 'ok' else 'FAIL 10 one review: ' || left(v_r::text, 300) end;
  v_err := pg_temp.t15_try(format('select public.admin_review_get(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 11 unknown review: ' || coalesce(v_err, 'no error') end;

  -- 12 approve A: moved, and the product rating cache counts it
  v_r := public.admin_review_moderate(v_a, 'approved', null, null);
  v_res := v_res || case when (v_r ->> 'changed')::boolean and v_r ->> 'from_status' = 'pending' and v_r ->> 'status' = 'approved'
                         then 'ok' else 'FAIL 12 approve: ' || v_r::text end;
  execute 'reset role';
  select p.rating_count into v_cnt from public.products p where p.id = v_pa;
  select count(*) into v_true from public.reviews r where r.product_id = v_pa and r.status = 'approved';
  v_res := v_res || case when v_cnt = v_true and v_true = v_base + 1 then 'ok'
                         else 'FAIL 13 rating cache after approve (cache ' || coalesce(v_cnt::text, 'null') || ', approved ' || v_true::text || ', before ' || v_base::text || ')' end;
  execute 'set local role authenticated';

  -- 14 approve again: nothing changes
  v_r := public.admin_review_moderate(v_a, 'approved', null, null);
  v_res := v_res || case when not (v_r ->> 'changed')::boolean then 'ok' else 'FAIL 14 approve again is a no-op: ' || v_r::text end;

  -- 15 hide needs a reason of at least 5 characters
  v_err := pg_temp.t15_move(v_a, 'hidden', null, null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 15 hide without reason refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t15_move(v_a, 'hidden', 'abcd', null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 16 hide with a 4 character reason refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t15_move(v_a, 'bogus', null, null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 17 unknown state refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t15_move(gen_random_uuid(), 'approved', null, null);
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 18 moderate unknown review: ' || coalesce(v_err, 'no error') end;

  -- 19 the version check: a wrong version is refused, the right one works
  v_ver := (public.admin_review_get(v_a) -> 'review' ->> 'version')::bigint;
  v_err := pg_temp.t15_move(v_a, 'hidden', 'spam link in the text', v_ver - 1000000);
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' then 'ok' else 'FAIL 19 wrong version refused: ' || coalesce(v_err, 'no error') end;
  v_r := public.admin_review_moderate(v_a, 'hidden', 'spam link in the text', v_ver);
  v_res := v_res || case when (v_r ->> 'changed')::boolean and v_r ->> 'status' = 'hidden' and (v_r ->> 'version') is not null
                         then 'ok' else 'FAIL 20 hide with the right version: ' || v_r::text end;

  -- 21 the reason is stored as the staff note; the rating cache drops it again
  v_r := public.admin_review_get(v_a);
  execute 'reset role';
  select p.rating_count into v_cnt from public.products p where p.id = v_pa;
  select count(*) into v_true from public.reviews r where r.product_id = v_pa and r.status = 'approved';
  execute 'set local role authenticated';
  v_res := v_res || case when v_r -> 'review' ->> 'staff_note' = 'spam link in the text' and v_cnt = v_true and v_true = v_base
                         then 'ok' else 'FAIL 21 reason stored and cache back (cache ' || coalesce(v_cnt::text, 'null') || ', approved ' || v_true::text || ', before ' || v_base::text || ')' end;

  -- 22 hidden -> pending is allowed
  v_r := public.admin_review_moderate(v_a, 'pending', null, null);
  v_res := v_res || case when (v_r ->> 'changed')::boolean and v_r ->> 'status' = 'pending' then 'ok' else 'FAIL 22 hidden back to pending: ' || v_r::text end;

  -- 23 reject B (reason needed), then a rejected review cannot be hidden
  v_err := pg_temp.t15_move(v_b, 'rejected', null, null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 23 reject without reason refused: ' || coalesce(v_err, 'no error') end;
  v_r := public.admin_review_moderate(v_b, 'rejected', 'not about the product', null);
  v_err := pg_temp.t15_move(v_b, 'hidden', 'second thoughts', null);
  v_res := v_res || case when v_r ->> 'status' = 'rejected' and v_err like 'VALIDATION_FAILED%' then 'ok'
                         else 'FAIL 24 rejected cannot be hidden: ' || v_r::text || ' / ' || coalesce(v_err, 'no error') end;

  -- 25 rejected -> approved is allowed, the cache counts it, then back to pending
  v_r := public.admin_review_moderate(v_b, 'approved', null, null);
  execute 'reset role';
  select p.rating_count into v_cnt from public.products p where p.id = v_pb;
  select count(*) into v_true from public.reviews r where r.product_id = v_pb and r.status = 'approved';
  execute 'set local role authenticated';
  v_res := v_res || case when v_r ->> 'status' = 'approved' and v_cnt = v_true and v_true >= 1
                         then 'ok' else 'FAIL 25 rejected to approved and cache (cache ' || coalesce(v_cnt::text, 'null') || ', approved ' || v_true::text || ')' end;
  v_r := public.admin_review_moderate(v_b, 'pending', null, null);
  execute 'reset role';
  select p.rating_count into v_cnt from public.products p where p.id = v_pb;
  select count(*) into v_true from public.reviews r where r.product_id = v_pb and r.status = 'approved';
  execute 'set local role authenticated';
  v_res := v_res || case when v_r ->> 'status' = 'pending' and v_cnt = v_true then 'ok' else 'FAIL 26 cache after pending (cache ' || coalesce(v_cnt::text, 'null') || ', approved ' || v_true::text || ')' end;

  -- 27 private note on C: saved, the state does not change, the list shows it
  v_ver := (public.admin_review_get(v_c) -> 'review' ->> 'version')::bigint;
  v_r := public.admin_review_add_note(v_c, 'check the order before deciding', v_ver);
  v_r2 := public.admin_review_get(v_c);
  v_res := v_res || case when v_r2 -> 'review' ->> 'staff_note' = 'check the order before deciding' and v_r2 -> 'review' ->> 'status' = 'pending'
                          and (v_r ->> 'version') is not null
                         then 'ok' else 'FAIL 27 note saved: ' || left(v_r2::text, 300) end;

  -- 28 note rules: empty, too long, unknown review, wrong version
  v_err := pg_temp.t15_note(v_c, '   ', null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 28 empty note refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t15_note(v_c, repeat('x', 1001), null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 29 too long note refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t15_note(gen_random_uuid(), 'a note', null);
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 30 note on unknown review: ' || coalesce(v_err, 'no error') end;
  v_ver := (public.admin_review_get(v_c) -> 'review' ->> 'version')::bigint;
  v_err := pg_temp.t15_note(v_c, 'another note', v_ver - 1000000);
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' then 'ok' else 'FAIL 31 note with wrong version refused: ' || coalesce(v_err, 'no error') end;

  -- ===== audit rows (read as the database owner) =====
  execute 'reset role';
  select count(*) into v_n from public.audit_log a
   where a.actor_id = v_staff and a.entity_id::text in (v_a::text, v_b::text, v_c::text);
  v_res := v_res || case when v_n >= 7 then 'ok' else 'FAIL 32 audit rows (found ' || v_n::text || ', expected 7 or more)' end;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t15$;

-- END OF FILE
