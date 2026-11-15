-- @path: supabase/tests/db/t17_admin_shipping.sql
-- Smart Fashion | Phase 8-K | test t17: admin shipping functions (permissions, zones with the one-state-one-active-zone and
-- one-default rules, version check, rates (standard / express, one per method), bulk PIN codes (check, official states,
-- add / update / change / remove), the Cash on Delivery charge, audit rows).
-- Run in the Supabase SQL Editor AFTER migration 20261111001200_admin_shipping_rpcs.sql.
-- Development project only. Needs one active staff member who may shipping.manage (your Owner).
-- Everything is undone at the end (including the temporary switching-off of your existing zones): you will see a red error
-- on purpose.
--   Expect the message to start with "ALL 47 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
-- NOTE: this whole file is ONE transaction, so now() never changes inside it. The "someone else saved first" checks (18, 31)
-- therefore use a version that is one microsecond too old, not a real second save.
-- GUESSES to check if it fails: that the audit triggers write rows for shipping_zones / shipping_rates, and that
-- settings_public accepts the key cod_charge_minor.

create or replace function pg_temp.t17_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

create or replace function pg_temp.t17_item(p_ov jsonb, p_list text, p_id uuid) returns jsonb
language sql as $f$
  select e from jsonb_array_elements(p_ov -> p_list) e where e ->> 'id' = p_id::text
$f$;

create or replace function pg_temp.t17_zsave(p_id uuid, p_ver bigint, p_data jsonb) returns text
language sql as $f$
  select pg_temp.t17_try(format('select public.admin_zone_save(%L::uuid, %L::bigint, %L::jsonb)', p_id, p_ver, p_data::text))
$f$;

create or replace function pg_temp.t17_rsave(p_id uuid, p_ver bigint, p_data jsonb) returns text
language sql as $f$
  select pg_temp.t17_try(format('select public.admin_rate_save(%L::uuid, %L::bigint, %L::jsonb)', p_id, p_ver, p_data::text))
$f$;

create or replace function pg_temp.t17_psave(p_zone uuid, p_rows jsonb, p_state text) returns text
language sql as $f$
  select pg_temp.t17_try(format('select public.admin_pincodes_save(%L::uuid, %L::jsonb, %L)', p_zone, p_rows::text, p_state))
$f$;

do $t17$
declare
  v_staff uuid;
  v_non   uuid := gen_random_uuid();
  v_res   text[] := '{}';
  v_err   text;
  v_r     jsonb;
  v_r2    jsonb;
  v_ov    jsonb;
  v_a     uuid;
  v_b     uuid;
  v_c     uuid;
  v_e     uuid;
  v_rs    uuid;
  v_rx    uuid;
  v_ver   bigint;
  v_ver2  bigint;
  v_n     integer;
  v_fail  text;
  v_codv  integer;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'shipping.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with shipping.manage';
  end if;

  -- clean slate for this test only (undone at the end): no existing zone is active or default
  update public.shipping_zones set is_default = false, is_active = false;

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_non, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t17_try('select public.admin_shipping_overview()');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff overview refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_try('select public.admin_pincodes_list(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 non-staff pin list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_zsave(null, null, '{"name":"ZZT17 NO","states":["Goa"]}'::jsonb);
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 3 non-staff zone save refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_try(format('select public.admin_zone_set_active(%L::uuid, true)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 4 non-staff zone switch refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_try(format('select public.admin_zone_delete(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 5 non-staff zone delete refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_rsave(null, null, '{"zone_id":null,"method":"standard"}'::jsonb);
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 6 non-staff rate save refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_psave(gen_random_uuid(), '[{"pincode":"899991","state":"Goa"}]'::jsonb, null);
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 7 non-staff pin save refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_try('select public.admin_cod_charge_save(4900, null)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 8 non-staff cod charge refused: ' || coalesce(v_err, 'no error') end;

  -- ===== staff with shipping.manage =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- 9 default zone (no states needed)
  v_r := public.admin_zone_save(null, null, '{"name":"ZZT17 Default","states":[],"is_default":true}'::jsonb);
  v_a := (v_r ->> 'id')::uuid;
  v_res := v_res || case when (v_r ->> 'created')::boolean and v_a is not null and (v_r ->> 'version') is not null
                         then 'ok' else 'FAIL 9 create default zone: ' || v_r::text end;

  -- 10 a normal zone with two states
  v_r := public.admin_zone_save(null, null, '{"name":"ZZT17 North","states":["Punjab","Haryana"]}'::jsonb);
  v_b := (v_r ->> 'id')::uuid;
  v_res := v_res || case when (v_r ->> 'created')::boolean and v_b is not null then 'ok' else 'FAIL 10 create zone: ' || v_r::text end;

  -- 11 overview shows both, one default, states, no PIN codes yet
  v_ov := public.admin_shipping_overview();
  v_r := pg_temp.t17_item(v_ov, 'zones', v_b);
  v_res := v_res || case when v_r is not null and jsonb_array_length(v_r -> 'states') = 2 and (v_r ->> 'pincode_count')::int = 0
                          and not (v_r ->> 'is_default')::boolean and (v_r ->> 'version') is not null
                          and (select count(*) from jsonb_array_elements(v_ov -> 'zones') z
                               where (z ->> 'is_default')::boolean and (z ->> 'is_active')::boolean) = 1
                         then 'ok' else 'FAIL 11 overview: ' || left(v_ov::text, 300) end;

  -- 12 to 16 refused zones
  v_err := pg_temp.t17_zsave(null, null, '{"name":"ZZT17 Clash","states":["Haryana"]}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%only one active zone%' then 'ok' else 'FAIL 12 state in two active zones refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_zsave(null, null, '{"name":"ZZT17 Atlantis","states":["Atlantis"]}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 13 unknown state refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_zsave(null, null, '{"name":"ZZT17 Empty","states":[]}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 14 zone without states refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_zsave(null, null, '{"name":"ZZT17 Off Default","states":[],"is_default":true,"is_active":false}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 15 switched-off default refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_zsave(null, null, '{"name":"ZZT17 North","states":["Goa"]}'::jsonb);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 16 duplicate name refused: ' || coalesce(v_err, 'no error') end;

  -- 17 edit with the right version
  v_ver := (pg_temp.t17_item(public.admin_shipping_overview(), 'zones', v_b) ->> 'version')::bigint;
  v_r := public.admin_zone_save(v_b, v_ver, '{"name":"ZZT17 North","states":["Punjab","Haryana","Chandigarh"]}'::jsonb);
  v_res := v_res || case when not (v_r ->> 'created')::boolean and (v_r ->> 'version') is not null
                          and jsonb_array_length(pg_temp.t17_item(public.admin_shipping_overview(), 'zones', v_b) -> 'states') = 3
                         then 'ok' else 'FAIL 17 edit zone: ' || v_r::text end;

  -- 18 an out-of-date version is refused
  v_err := pg_temp.t17_zsave(v_b, v_ver - 1, '{"name":"ZZT17 North","states":["Punjab"]}'::jsonb);
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' then 'ok' else 'FAIL 18 stale version refused: ' || coalesce(v_err, 'no error') end;

  -- 19 making North the default takes the default away from the first zone
  v_ver := (pg_temp.t17_item(public.admin_shipping_overview(), 'zones', v_b) ->> 'version')::bigint;
  perform public.admin_zone_save(v_b, v_ver, '{"name":"ZZT17 North","states":["Punjab","Haryana","Chandigarh"],"is_default":true}'::jsonb);
  v_ov := public.admin_shipping_overview();
  v_res := v_res || case when (pg_temp.t17_item(v_ov, 'zones', v_b) ->> 'is_default')::boolean
                          and not (pg_temp.t17_item(v_ov, 'zones', v_a) ->> 'is_default')::boolean
                         then 'ok' else 'FAIL 19 default moves: ' || left(v_ov::text, 300) end;

  -- 20 the default cannot just be un-defaulted; make the first zone the default again the proper way
  v_ver := (pg_temp.t17_item(v_ov, 'zones', v_b) ->> 'version')::bigint;
  v_err := pg_temp.t17_zsave(v_b, v_ver, '{"name":"ZZT17 North","states":["Punjab","Haryana","Chandigarh"],"is_default":false}'::jsonb);
  v_ver2 := (pg_temp.t17_item(v_ov, 'zones', v_a) ->> 'version')::bigint;
  perform public.admin_zone_save(v_a, v_ver2, '{"name":"ZZT17 Default","states":[],"is_default":true}'::jsonb);
  v_ov := public.admin_shipping_overview();
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' and (pg_temp.t17_item(v_ov, 'zones', v_a) ->> 'is_default')::boolean
                         then 'ok' else 'FAIL 20 default rule: ' || coalesce(v_err, 'no error') end;

  -- 21 the default zone cannot be switched off
  v_err := pg_temp.t17_try(format('select public.admin_zone_set_active(%L::uuid, false)', v_a));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 21 default stays on: ' || coalesce(v_err, 'no error') end;

  -- 22 a normal zone can be switched off and on again
  v_r := public.admin_zone_save(null, null, '{"name":"ZZT17 West","states":["Goa"]}'::jsonb);
  v_c := (v_r ->> 'id')::uuid;
  v_r := public.admin_zone_set_active(v_c, false);
  v_r2 := public.admin_zone_set_active(v_c, true);
  v_res := v_res || case when (v_r ->> 'changed')::boolean and (v_r2 ->> 'changed')::boolean and (v_r2 ->> 'is_active')::boolean
                         then 'ok' else 'FAIL 22 switch zone: ' || v_r::text || v_r2::text end;

  -- ===== rates =====
  -- 23 a standard rate
  v_r := public.admin_rate_save(null, null, jsonb_build_object('zone_id', v_b, 'method', 'standard', 'name', 'Standard',
         'charge_minor', 4900, 'free_above_minor', 99900, 'estimated_min_days', 3, 'estimated_max_days', 5));
  v_rs := (v_r ->> 'id')::uuid;
  v_ov := public.admin_shipping_overview();
  v_res := v_res || case when (v_r ->> 'created')::boolean and (pg_temp.t17_item(v_ov, 'rates', v_rs) ->> 'charge_minor')::bigint = 4900
                          and (pg_temp.t17_item(v_ov, 'rates', v_rs) ->> 'free_above_minor')::bigint = 99900
                         then 'ok' else 'FAIL 23 create rate: ' || v_r::text end;

  -- 24 only one standard rate per zone
  v_err := pg_temp.t17_rsave(null, null, jsonb_build_object('zone_id', v_b, 'method', 'standard', 'name', 'Again',
         'charge_minor', 100, 'estimated_min_days', 1, 'estimated_max_days', 2));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%already has%' then 'ok' else 'FAIL 24 duplicate method refused: ' || coalesce(v_err, 'no error') end;

  -- 25 an express rate with no free level
  v_r := public.admin_rate_save(null, null, jsonb_build_object('zone_id', v_b, 'method', 'express', 'name', 'Express',
         'charge_minor', 9900, 'estimated_min_days', 1, 'estimated_max_days', 2));
  v_rx := (v_r ->> 'id')::uuid;
  v_ov := public.admin_shipping_overview();
  v_res := v_res || case when (v_r ->> 'created')::boolean and (pg_temp.t17_item(v_ov, 'rates', v_rx) -> 'free_above_minor') = 'null'::jsonb
                         then 'ok' else 'FAIL 25 express rate: ' || v_r::text end;

  -- 26 to 29 refused rates
  v_err := pg_temp.t17_rsave(null, null, jsonb_build_object('zone_id', v_c, 'method', 'overnight', 'name', 'X', 'charge_minor', 1, 'estimated_min_days', 1, 'estimated_max_days', 2));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 26 bad method refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_rsave(null, null, jsonb_build_object('zone_id', v_c, 'method', 'standard', 'name', 'X', 'charge_minor', -1, 'estimated_min_days', 1, 'estimated_max_days', 2));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 27 negative charge refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_rsave(null, null, jsonb_build_object('zone_id', v_c, 'method', 'standard', 'name', 'X', 'charge_minor', 100, 'estimated_min_days', 5, 'estimated_max_days', 2));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 28 days in wrong order refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_rsave(null, null, jsonb_build_object('zone_id', v_c, 'method', 'standard', 'name', 'X', 'charge_minor', 100, 'free_above_minor', 0, 'estimated_min_days', 1, 'estimated_max_days', 2));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 29 free level 0 refused: ' || coalesce(v_err, 'no error') end;

  -- 30 edit a rate, 31 an out-of-date version is refused, 32 zone and method are fixed
  v_ver := (pg_temp.t17_item(public.admin_shipping_overview(), 'rates', v_rs) ->> 'version')::bigint;
  v_r := public.admin_rate_save(v_rs, v_ver, jsonb_build_object('zone_id', v_b, 'method', 'standard', 'name', 'Standard',
         'charge_minor', 5900, 'free_above_minor', 79900, 'estimated_min_days', 2, 'estimated_max_days', 4));
  v_res := v_res || case when not (v_r ->> 'created')::boolean and (v_r ->> 'version') is not null
                          and (pg_temp.t17_item(public.admin_shipping_overview(), 'rates', v_rs) ->> 'charge_minor')::bigint = 5900
                         then 'ok' else 'FAIL 30 edit rate: ' || v_r::text end;
  v_err := pg_temp.t17_rsave(v_rs, v_ver - 1, jsonb_build_object('zone_id', v_b, 'method', 'standard', 'name', 'Standard',
         'charge_minor', 1, 'estimated_min_days', 1, 'estimated_max_days', 2));
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' then 'ok' else 'FAIL 31 stale rate version refused: ' || coalesce(v_err, 'no error') end;
  v_ver := (pg_temp.t17_item(public.admin_shipping_overview(), 'rates', v_rs) ->> 'version')::bigint;
  v_err := pg_temp.t17_rsave(v_rs, v_ver, jsonb_build_object('zone_id', v_b, 'method', 'express', 'name', 'Standard',
         'charge_minor', 1, 'estimated_min_days', 1, 'estimated_max_days', 2));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 32 method of a rate is fixed: ' || coalesce(v_err, 'no error') end;

  -- 33 switch a rate off, 34 delete a rate
  v_r := public.admin_rate_set_active(v_rx, false);
  v_res := v_res || case when (v_r ->> 'changed')::boolean and not (v_r ->> 'is_active')::boolean then 'ok' else 'FAIL 33 switch rate: ' || v_r::text end;
  v_r := public.admin_rate_delete(v_rx);
  v_res := v_res || case when (v_r ->> 'deleted')::boolean and pg_temp.t17_item(public.admin_shipping_overview(), 'rates', v_rx) is null
                         then 'ok' else 'FAIL 34 delete rate: ' || v_r::text end;

  -- ===== PIN codes =====
  -- 35 add three (one with a city and its own state, two using the default state)
  v_r := public.admin_pincodes_save(v_b, '[{"pincode":"899991","city":"Test City","state":"Punjab","cod_available":true},{"pincode":"899992"},{"pincode":"899993","cod_available":false}]'::jsonb, 'Haryana');
  v_res := v_res || case when (v_r ->> 'added')::int = 3 and (v_r ->> 'updated')::int = 0 then 'ok' else 'FAIL 35 add PIN codes: ' || v_r::text end;

  -- 36 one old, one new, one repeated inside the list
  v_r := public.admin_pincodes_save(v_b, '[{"pincode":"899991","state":"Punjab","cod_available":false},{"pincode":"899994","state":"Punjab"},{"pincode":"899994","state":"Punjab"}]'::jsonb, null);
  v_res := v_res || case when (v_r ->> 'added')::int = 1 and (v_r ->> 'updated')::int = 1 then 'ok' else 'FAIL 36 add and update: ' || v_r::text end;

  -- 37 to 40 refused lists (nothing is saved)
  v_err := pg_temp.t17_psave(v_b, '[{"pincode":"012345","state":"Goa"}]'::jsonb, null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 37 bad PIN refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_psave(v_b, '[{"pincode":"899995","state":"Atlantis"}]'::jsonb, null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 38 unknown state refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_psave(v_b, '[{"pincode":"899995"}]'::jsonb, null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 39 missing state refused: ' || coalesce(v_err, 'no error') end;
  execute 'reset role';
  v_e := gen_random_uuid();
  insert into public.shipping_zones (id, name, states, is_active) values (v_e, 'ZZT17 Off', array['Assam'], false);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t17_psave(v_e, '[{"pincode":"899995","state":"Assam"}]'::jsonb, null);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' and not exists (select 1 from public.serviceable_pincodes where pincode = '899995')
                         then 'ok' else 'FAIL 40 switched-off zone refused: ' || coalesce(v_err, 'no error') end;

  -- 41 the list: search, zone filter, cod filter, zone count
  v_r := public.admin_pincodes_list('{"search":"8999"}'::jsonb);
  v_r2 := public.admin_pincodes_list(jsonb_build_object('zone_id', v_b, 'cod', 'no_cod'));
  v_res := v_res || case when (v_r ->> 'total')::int = 4 and (v_r2 ->> 'total')::int = 2
                          and (pg_temp.t17_item(public.admin_shipping_overview(), 'zones', v_b) ->> 'pincode_count')::int = 4
                         then 'ok' else 'FAIL 41 pin list: ' || left(v_r::text, 200) || ' / ' || left(v_r2::text, 200) end;

  -- 42 change many at once
  v_r := public.admin_pincodes_set(array['899991', '899992'], 'cod_on');
  v_r2 := public.admin_pincodes_list(jsonb_build_object('zone_id', v_b, 'cod', 'no_cod'));
  v_res := v_res || case when (v_r ->> 'changed')::int = 2 and (v_r2 ->> 'total')::int = 1 then 'ok' else 'FAIL 42 change PIN codes: ' || v_r::text end;
  v_err := pg_temp.t17_try('select public.admin_pincodes_set(array[''899991''], ''explode'')');
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 43 bad action refused: ' || coalesce(v_err, 'no error') end;

  -- 44 a zone with PIN codes is not deleted; after removing them it is
  v_err := pg_temp.t17_try(format('select public.admin_zone_delete(%L::uuid)', v_b));
  v_r := public.admin_pincodes_set(array['899991', '899992', '899993', '899994'], 'remove');
  v_r2 := public.admin_zone_delete(v_b);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' and (v_r ->> 'changed')::int = 4 and (v_r2 ->> 'deleted')::boolean
                         then 'ok' else 'FAIL 44 zone delete rules: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t17_try(format('select public.admin_zone_delete(%L::uuid)', v_a));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 45 default zone not deleted: ' || coalesce(v_err, 'no error') end;

  -- 46 Cash on Delivery charge: save, stale version refused, bad value refused
  v_ov := public.admin_shipping_overview();
  v_codv := (v_ov -> 'cod' ->> 'version')::int;
  v_r := public.admin_cod_charge_save(4900, v_codv);
  v_err := pg_temp.t17_try(format('select public.admin_cod_charge_save(5900, %L::integer)', coalesce(v_codv, 0)));
  v_res := v_res || case when (v_r ->> 'value')::bigint = 4900
                          and (public.admin_shipping_overview() -> 'cod' ->> 'value')::bigint = 4900
                          and (v_err like 'CONFLICT_VERSION%' or v_codv is null)
                          and pg_temp.t17_try('select public.admin_cod_charge_save(-1, null)') like 'VALIDATION_FAILED%'
                         then 'ok' else 'FAIL 46 cod charge: ' || v_r::text || ' / ' || coalesce(v_err, 'no error') end;

  -- ===== audit rows (read as the database owner) =====
  execute 'reset role';
  select count(*) into v_n from public.audit_log a
   where a.actor_id = v_staff and (a.entity_id in (v_a::text, v_b::text, v_c::text, v_rs::text, v_rx::text)
                                   or (a.entity_type = 'serviceable_pincodes' and a.action like 'bulk_%'));
  v_res := v_res || case when v_n >= 8 then 'ok' else 'FAIL 47 audit rows (found ' || v_n::text || ', expected 8 or more)' end;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t17$;

-- END OF FILE
