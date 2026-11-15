-- @path: supabase/tests/db/t14_admin_coupons.sql
-- Smart Fashion | Phase 8-H | test t14: admin coupon functions (permissions, create percent / fixed / scheduled / expired,
-- refused values, duplicate code, list filters / search / sort / paging, one coupon with usage, edit with the version check,
-- switch on and off, safe delete, a used coupon is never deleted and keeps its code, audit rows).
-- Run in the Supabase SQL Editor AFTER migration 20261111000900_admin_coupons_rpcs.sql.
-- Development project only. Needs one active staff member who may coupons.manage (your Owner).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 42 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
-- If your database has no order yet, the six checks that need a used coupon (35 to 40) are skipped and the message says
--   "SKIPPED". Then place one test order (even cash on delivery) and run this file again.
-- GUESSES to check if it fails: that the audit trigger on `coupons` writes rows to audit_log, that the touch trigger raises
-- `version` on every update (check 27), and that coupon_redemptions accepts the columns coupon_id, order_id, status,
-- discount_minor (and user_id when it is required).

create or replace function pg_temp.t14_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

create or replace function pg_temp.t14_save(p_id uuid, p_ver integer, p_data jsonb) returns text
language plpgsql as $f$
begin
  return pg_temp.t14_try(format('select public.admin_coupon_save(%L::uuid, %L::integer, %L::jsonb)', p_id, p_ver, p_data::text));
end;
$f$;

create or replace function pg_temp.t14_redeem(p_c uuid, p_o uuid, p_s text, p_d bigint) returns text
language plpgsql as $f$
begin
  begin
    insert into public.coupon_redemptions (coupon_id, order_id, status, discount_minor) values (p_c, p_o, p_s, p_d);
    return null;
  exception when not_null_violation then
    insert into public.coupon_redemptions (coupon_id, order_id, user_id, status, discount_minor)
    select p_c, p_o, o.user_id, p_s, p_d from public.orders o where o.id = p_o;
    return null;
  end;
exception when others then
  return sqlerrm;
end;
$f$;

do $t14$
declare
  v_staff uuid;
  v_non   uuid := gen_random_uuid();
  v_res   text[] := '{}';
  v_skip  text := null;
  v_err   text;
  v_r     jsonb;
  v_r2    jsonb;
  v_pct   uuid;
  v_fix   uuid;
  v_sch   uuid;
  v_exp   uuid;
  v_used  uuid;
  v_ver   integer;
  v_ver2  integer;
  v_o1    uuid;
  v_o2    uuid;
  v_n     integer;
  v_fail  text;
  v_base  jsonb;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'coupons.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with coupons.manage';
  end if;

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_non, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t14_try('select public.admin_coupons_list(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_try(format('select public.admin_coupon_get(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 non-staff get refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null, '{"code":"ZZT14NO","type":"percent","percent":10}'::jsonb);
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 3 non-staff save refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_try(format('select public.admin_coupon_set_active(%L::uuid, true)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 4 non-staff switch refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_try(format('select public.admin_coupon_delete(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 5 non-staff delete refused: ' || coalesce(v_err, 'no error') end;

  -- ===== staff with coupons.manage =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- 6 create a percentage coupon
  v_r := public.admin_coupon_save(null, null,
    '{"code":"ZZT14PCT","description":"zzt14 ten percent","type":"percent","percent":10,"min_order_minor":49900,"max_discount_minor":20000,"usage_limit":100,"per_user_limit":2}'::jsonb);
  v_pct := (v_r ->> 'id')::uuid;
  v_res := v_res || case when (v_r ->> 'created')::boolean and v_pct is not null and (v_r ->> 'version') is not null
                         then 'ok' else 'FAIL 6 create percent coupon: ' || v_r::text end;

  -- 7 it reads back as a plain percent, active, never used
  v_r := public.admin_coupon_get(v_pct);
  v_res := v_res || case when v_r -> 'coupon' ->> 'type' = 'percent' and (v_r -> 'coupon' ->> 'percent')::numeric = 10
                          and (v_r -> 'coupon' ->> 'amount_minor') is null and (v_r -> 'coupon' ->> 'min_order_minor')::bigint = 49900
                          and (v_r -> 'coupon' ->> 'max_discount_minor')::bigint = 20000 and v_r -> 'coupon' ->> 'state' = 'active'
                          and (v_r -> 'coupon' ->> 'used_count')::int = 0 and (v_r -> 'coupon' ->> 'usage_limit')::int = 100
                          and (v_r -> 'coupon' ->> 'per_user_limit')::int = 2
                         then 'ok' else 'FAIL 7 percent coupon reads back: ' || left(v_r::text, 300) end;

  -- 8 create a fixed coupon with the two flags on
  v_r := public.admin_coupon_save(null, null,
    '{"code":"ZZT14FIX","type":"fixed","amount_minor":10000,"usage_limit":5,"per_user_limit":1,"first_order_only":true,"excludes_discounted_items":true}'::jsonb);
  v_fix := (v_r ->> 'id')::uuid;
  v_r2 := public.admin_coupon_get(v_fix);
  v_res := v_res || case when (v_r ->> 'created')::boolean and v_r2 -> 'coupon' ->> 'type' = 'fixed'
                          and (v_r2 -> 'coupon' ->> 'amount_minor')::bigint = 10000 and (v_r2 -> 'coupon' ->> 'percent') is null
                          and (v_r2 -> 'coupon' ->> 'first_order_only')::boolean and (v_r2 -> 'coupon' ->> 'excludes_discounted_items')::boolean
                         then 'ok' else 'FAIL 8 fixed coupon: ' || left(v_r2::text, 300) end;

  -- 9 a coupon that starts next week is "scheduled"
  v_r := public.admin_coupon_save(null, null,
    jsonb_build_object('code', 'ZZT14SCH', 'type', 'percent', 'percent', 5, 'starts_at', now() + interval '7 days'));
  v_sch := (v_r ->> 'id')::uuid;
  v_r2 := public.admin_coupon_get(v_sch);
  v_res := v_res || case when v_r2 -> 'coupon' ->> 'state' = 'scheduled' then 'ok' else 'FAIL 9 scheduled state: ' || left(v_r2::text, 300) end;

  -- 10 a coupon that ended yesterday is "expired"
  v_r := public.admin_coupon_save(null, null,
    jsonb_build_object('code', 'ZZT14EXP', 'type', 'percent', 'percent', 5, 'starts_at', now() - interval '10 days', 'ends_at', now() - interval '1 day'));
  v_exp := (v_r ->> 'id')::uuid;
  v_r2 := public.admin_coupon_get(v_exp);
  v_res := v_res || case when v_r2 -> 'coupon' ->> 'state' = 'expired' then 'ok' else 'FAIL 10 expired state: ' || left(v_r2::text, 300) end;

  -- 11 to 20 refused values (nothing is saved)
  v_err := pg_temp.t14_save(null, null, '{"code":"a b","type":"percent","percent":10}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 11 bad code refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null, '{"code":"ZZT14BAD","type":"percent","percent":0}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 12 percent 0 refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null, '{"code":"ZZT14BAD","type":"percent","percent":101}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 13 percent 101 refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null, '{"code":"ZZT14BAD","type":"fixed","amount_minor":50}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 14 fixed under Rs 1 refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null, '{"code":"ZZT14BAD","type":"fixed","amount_minor":5000,"max_discount_minor":5000}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 15 fixed with a maximum refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null,
    jsonb_build_object('code', 'ZZT14BAD', 'type', 'percent', 'percent', 5, 'starts_at', now() + interval '2 days', 'ends_at', now() + interval '1 day'));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 16 end before start refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null, '{"code":"ZZT14BAD","type":"percent","percent":5,"usage_limit":2,"per_user_limit":3}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 17 per-customer above total refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null, '{"code":"ZZT14BAD","type":"bogus","percent":5}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 18 unknown type refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null, '{"code":"ZZT14BAD","type":"percent","percent":"abc"}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 19 text instead of a number refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(null, null, '{"code":"ZZT14PCT","type":"percent","percent":5}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 20 duplicate code refused: ' || coalesce(v_err, 'no error') end;

  -- 21 list: search finds the 4 test coupons; counts hold at least them
  v_r := public.admin_coupons_list('{"search":"zzt14"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 4 and (v_r -> 'counts' ->> 'all')::int >= 4 and (v_r -> 'counts' ->> 'scheduled')::int >= 1
                          and (v_r -> 'counts' ->> 'expired')::int >= 1
                         then 'ok' else 'FAIL 21 list search and counts: ' || left(v_r::text, 300) end;

  -- 22 filters
  v_r := public.admin_coupons_list('{"search":"zzt14","filter":"scheduled"}'::jsonb);
  v_r2 := public.admin_coupons_list('{"search":"zzt14","filter":"expired"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 1 and v_r -> 'rows' -> 0 ->> 'code' = 'ZZT14SCH'
                          and (v_r2 ->> 'total')::int = 1 and v_r2 -> 'rows' -> 0 ->> 'code' = 'ZZT14EXP'
                         then 'ok' else 'FAIL 22 scheduled and expired filters: ' || left(v_r::text, 200) end;
  v_r := public.admin_coupons_list('{"search":"zzt14","filter":"active"}'::jsonb);
  v_r2 := public.admin_coupons_list('{"search":"zzt14","filter":"disabled"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 2 and (v_r2 ->> 'total')::int = 0
                         then 'ok' else 'FAIL 23 active and disabled filters: ' || left(v_r::text, 200) end;

  -- 24 sort by code and paging
  v_r := public.admin_coupons_list('{"search":"zzt14","sort":"code","direction":"asc"}'::jsonb);
  v_r2 := public.admin_coupons_list('{"search":"zzt14","sort":"code","direction":"asc","page":2,"page_size":1}'::jsonb);
  v_res := v_res || case when v_r -> 'rows' -> 0 ->> 'code' = 'ZZT14EXP' and v_r -> 'rows' -> 3 ->> 'code' = 'ZZT14SCH'
                          and (v_r2 ->> 'total')::int = 4 and jsonb_array_length(v_r2 -> 'rows') = 1 and v_r2 -> 'rows' -> 0 ->> 'code' = 'ZZT14FIX'
                         then 'ok' else 'FAIL 24 sort and paging: ' || left(v_r::text, 200) end;

  -- 25 an unknown filter word falls back to "all"; a list row carries state and used_count
  v_r := public.admin_coupons_list('{"search":"zzt14","filter":"bogus"}'::jsonb);
  v_r2 := public.admin_coupons_list('{"search":"zzt14pct"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 4 and v_r2 -> 'rows' -> 0 ->> 'state' = 'active' and (v_r2 -> 'rows' -> 0 ->> 'used_count')::int = 0
                         then 'ok' else 'FAIL 25 filter fallback and row fields: ' || left(v_r2::text, 200) end;

  -- 26 unknown coupon
  v_err := pg_temp.t14_try(format('select public.admin_coupon_get(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 26 unknown coupon: ' || coalesce(v_err, 'no error') end;

  -- 27 edit with the right version: saved, version goes up
  v_r := public.admin_coupon_get(v_pct);
  v_ver := (v_r -> 'coupon' ->> 'version')::int;
  v_base := '{"code":"ZZT14PCT","description":"zzt14 changed","type":"percent","percent":10,"min_order_minor":49900,"max_discount_minor":20000,"usage_limit":100,"per_user_limit":2}'::jsonb;
  v_r2 := public.admin_coupon_save(v_pct, v_ver, v_base);
  v_ver2 := (v_r2 ->> 'version')::int;
  v_r := public.admin_coupon_get(v_pct);
  v_res := v_res || case when not (v_r2 ->> 'created')::boolean and v_ver2 > v_ver and v_r -> 'coupon' ->> 'description' = 'zzt14 changed'
                         then 'ok' else 'FAIL 27 edit with version (was ' || v_ver::text || ', now ' || coalesce(v_ver2::text, 'null') || ')' end;

  -- 28 the old version is refused; so is a missing version
  v_err := pg_temp.t14_save(v_pct, v_ver, v_base);
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' then 'ok' else 'FAIL 28 stale version refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t14_save(v_pct, null, v_base);
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' then 'ok' else 'FAIL 29 missing version refused: ' || coalesce(v_err, 'no error') end;

  -- 30 editing an unknown coupon
  v_err := pg_temp.t14_save(gen_random_uuid(), 1, v_base);
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 30 edit unknown coupon: ' || coalesce(v_err, 'no error') end;

  -- 31 switch off: saved, state disabled; same again changes nothing
  v_r := public.admin_coupon_get(v_fix);
  v_ver := (v_r -> 'coupon' ->> 'version')::int;
  v_r2 := public.admin_coupon_set_active(v_fix, false, v_ver);
  v_r := public.admin_coupon_set_active(v_fix, false);
  v_res := v_res || case when (v_r2 ->> 'changed')::boolean and not (v_r ->> 'changed')::boolean
                          and public.admin_coupon_get(v_fix) -> 'coupon' ->> 'state' = 'disabled'
                         then 'ok' else 'FAIL 31 switch off: ' || v_r2::text || ' / ' || v_r::text end;

  -- 32 switch on with an old version is refused; with no version it works; empty choice refused
  v_err := pg_temp.t14_try(format('select public.admin_coupon_set_active(%L::uuid, true, %s)', v_fix, v_ver));
  v_r := public.admin_coupon_set_active(v_fix, true);
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' and (v_r ->> 'changed')::boolean and public.admin_coupon_get(v_fix) -> 'coupon' ->> 'state' = 'active'
                         then 'ok' else 'FAIL 32 switch on: ' || coalesce(v_err, 'no error') || ' / ' || v_r::text end;
  v_err := pg_temp.t14_try(format('select public.admin_coupon_set_active(%L::uuid, null::boolean)', v_fix));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 33 empty choice refused: ' || coalesce(v_err, 'no error') end;

  -- 34 delete an unknown coupon; delete an unused one; it is then gone
  v_err := pg_temp.t14_try(format('select public.admin_coupon_delete(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 34 delete unknown: ' || coalesce(v_err, 'no error') end;
  v_r := public.admin_coupon_delete(v_exp);
  v_err := pg_temp.t14_try(format('select public.admin_coupon_get(%L::uuid)', v_exp));
  v_res := v_res || case when (v_r ->> 'deleted')::boolean and v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 34b delete unused coupon: ' || v_r::text end;

  -- a coupon that allows only one use, for the "used up" checks
  v_r := public.admin_coupon_save(null, null, '{"code":"ZZT14USED","type":"fixed","amount_minor":5000,"usage_limit":1,"per_user_limit":1}'::jsonb);
  v_used := (v_r ->> 'id')::uuid;

  -- ===== give two coupons some usage (as the database owner) =====
  execute 'reset role';
  select o.id into v_o1 from public.orders o order by o.created_at limit 1;
  select o.id into v_o2 from public.orders o order by o.created_at offset 1 limit 1;
  if v_o2 is null then v_o2 := v_o1; end if;
  if v_o1 is null then
    v_skip := 'no order exists yet, so the used-coupon checks 35 to 40 were not run';
  else
    v_err := pg_temp.t14_redeem(v_pct, v_o1, 'redeemed', 5000);
    if v_err is not null then
      v_skip := 'could not create a test redemption (' || v_err || '), so the used-coupon checks 35 to 40 were not run';
    else
      v_err := pg_temp.t14_redeem(v_pct, v_o2, 'released', 3000);   -- a released one must NOT count
      v_err := pg_temp.t14_redeem(v_used, v_o1, 'pending', 2000);
      if v_err is not null then
        v_skip := 'could not create the pending redemption (' || v_err || '), so the used-coupon checks 35 to 40 were not run';
      end if;
    end if;
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  if v_skip is null then
    -- 35 usage: one redeemed, released not counted, recent list has the order number
    v_r := public.admin_coupon_get(v_pct);
    v_res := v_res || case when (v_r -> 'usage' ->> 'redeemed')::int = 1 and (v_r -> 'usage' ->> 'discount_redeemed_minor')::bigint = 5000
                            and (v_r -> 'coupon' ->> 'used_count')::int = 1 and jsonb_array_length(v_r -> 'recent') >= 1
                            and (v_r -> 'recent' -> 0 ->> 'order_number') is not null
                           then 'ok' else 'FAIL 35 usage numbers: ' || left(v_r::text, 400) end;

    -- 36 "used up" state and filter; the list shows the used count
    v_r := public.admin_coupons_list('{"search":"zzt14","filter":"used_up"}'::jsonb);
    v_r2 := public.admin_coupons_list('{"search":"zzt14pct"}'::jsonb);
    v_res := v_res || case when (v_r ->> 'total')::int = 1 and v_r -> 'rows' -> 0 ->> 'code' = 'ZZT14USED' and (v_r -> 'counts' ->> 'used_up')::int >= 1
                            and (v_r2 -> 'rows' -> 0 ->> 'used_count')::int = 1
                           then 'ok' else 'FAIL 36 used up state: ' || left(v_r::text, 300) end;

    -- 37 a used coupon is never deleted
    v_err := pg_temp.t14_try(format('select public.admin_coupon_delete(%L::uuid)', v_pct));
    v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 37 used coupon not deleted: ' || coalesce(v_err, 'no error') end;
    v_err := pg_temp.t14_try(format('select public.admin_coupon_get(%L::uuid)', v_pct));
    v_res := v_res || case when v_err is null then 'ok' else 'FAIL 38 used coupon still there: ' || v_err end;

    -- 39 a used coupon keeps its code, but other fields can still change
    v_r := public.admin_coupon_get(v_pct);
    v_ver := (v_r -> 'coupon' ->> 'version')::int;
    v_err := pg_temp.t14_save(v_pct, v_ver,
      '{"code":"ZZT14OTHER","description":"zzt14 changed","type":"percent","percent":10,"min_order_minor":49900,"max_discount_minor":20000,"usage_limit":100,"per_user_limit":2}'::jsonb);
    v_r2 := public.admin_coupon_save(v_pct, v_ver,
      '{"code":"ZZT14PCT","description":"zzt14 used and edited","type":"percent","percent":10,"min_order_minor":49900,"max_discount_minor":20000,"usage_limit":100,"per_user_limit":2}'::jsonb);
    v_res := v_res || case when v_err like 'VALIDATION_FAILED%' and not (v_r2 ->> 'created')::boolean
                           then 'ok' else 'FAIL 39 code locked once used: ' || coalesce(v_err, 'no error') end;

    -- 40 a used coupon can be disabled
    v_r := public.admin_coupon_set_active(v_pct, false);
    v_res := v_res || case when (v_r ->> 'changed')::boolean and public.admin_coupon_get(v_pct) -> 'coupon' ->> 'state' = 'disabled'
                           then 'ok' else 'FAIL 40 disable used coupon: ' || v_r::text end;
  end if;

  -- ===== audit rows (read as the database owner) =====
  execute 'reset role';
  select count(*) into v_n from public.audit_log a
   where a.actor_id = v_staff and a.entity_id in (v_pct::text, v_fix::text, v_sch::text, v_exp::text, v_used::text);
  v_res := v_res || case when v_n >= 6 then 'ok' else 'FAIL 41 audit rows (found ' || v_n::text || ', expected 6 or more)' end;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  if v_skip is not null then
    raise exception 'ALL % CHECKS PASSED, BUT SKIPPED: % (this error is on purpose: it undoes the test data)', cardinality(v_res), v_skip;
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t14$;

-- END OF FILE
