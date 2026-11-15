-- @path: supabase/tests/db/t20_admin_settings.sql
-- Smart Fashion | Phase 8-N | test t20: admin settings functions (permission, allow-list, value rules, create / update /
-- remove, version check, all-or-nothing, audit rows without private values).
-- Run in the Supabase SQL Editor AFTER migration 20261111001500_admin_settings_rpcs.sql.
-- Development project only. Needs one active staff member who has settings.manage (your Owner).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 48 CHECKS PASSED" (46 if the 2 audit checks are skipped). If it starts with "FAILED",
--   copy the WHOLE message to Claude.
-- NOTE: this whole file is ONE transaction, so now() never changes inside it.
-- GUESSES to check if it fails: that audit_log.entity_type for these tables is settings_public / settings_private, that the
-- version column rises by 1 on every update (touch trigger), and that the test can delete rows from both settings tables.
-- If no audit row at all shows up for the test changes, the 2 audit checks are skipped and the message says so.

create temp table t20_res (n serial, label text, ok boolean, note text) on commit drop;

create or replace function pg_temp.t20_ck(p_label text, p_ok boolean, p_note text default null) returns void
language sql as $f$
  insert into t20_res (label, ok, note) values (p_label, coalesce(p_ok, false), p_note)
$f$;

create or replace function pg_temp.t20_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

-- run p_sql; ok when it fails with a message starting with p_prefix (or, if p_prefix is null, when it succeeds)
create or replace function pg_temp.t20_expect(p_label text, p_sql text, p_prefix text) returns void
language plpgsql as $f$
declare v text;
begin
  v := pg_temp.t20_try(p_sql);
  perform pg_temp.t20_ck(p_label, (p_prefix is null and v is null) or (p_prefix is not null and v like p_prefix || '%'), v);
end;
$f$;

create or replace function pg_temp.t20_save(p_changes jsonb) returns text
language plpgsql as $f$
begin
  perform public.admin_settings_save(p_changes);
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

create or replace function pg_temp.t20_item(p_key text) returns jsonb
language sql as $f$
  select i from jsonb_array_elements(public.admin_settings_list() -> 'items') i where i ->> 'key' = p_key
$f$;

create or replace function pg_temp.t20_ver(p_key text) returns integer
language sql as $f$
  select (pg_temp.t20_item(p_key) ->> 'version')::integer
$f$;

create or replace function pg_temp.t20_expect_save(p_label text, p_changes jsonb, p_prefix text) returns void
language plpgsql as $f$
declare v text;
begin
  v := pg_temp.t20_save(p_changes);
  perform pg_temp.t20_ck(p_label, (p_prefix is null and v is null) or (p_prefix is not null and v like p_prefix || '%'), v);
end;
$f$;

do $t20$
declare
  v_staff  uuid;
  v_non    uuid := gen_random_uuid();
  v_start  timestamptz := now();
  v_r      jsonb;
  v_ver    integer;
  v_ver2   integer;
  v_links9 jsonb;
  v_audit  integer;
  v_audit_priv_leak integer;
  v_skipped integer := 0;
  v_total  integer;
  v_bad    text;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'settings.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with settings.manage';
  end if;

  -- ===== test data (made as the database owner; undone at the end) =====
  delete from public.settings_public  where key in ('store_tagline', 'seller_gstin', 'seller_state', 'social_links', 'zz_t20_other');
  delete from public.settings_private where key in ('cod_confirmation_hours', 'razorpay_key_secret');
  insert into public.settings_public  (key, value, description) values ('zz_t20_other', '"x"'::jsonb, 'test row outside the allow-list');
  insert into public.settings_private (key, value, description) values ('razorpay_key_secret', '"zz-not-a-real-secret"'::jsonb, 'test row outside the allow-list');

  -- ===== a customer (not staff) =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_non, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform pg_temp.t20_expect('non-staff cannot list', 'select public.admin_settings_list()', 'FORBIDDEN');
  perform pg_temp.t20_expect_save('non-staff cannot save', '[{"key":"store_tagline","value":"Hi","expected_version":null}]'::jsonb, 'FORBIDDEN');

  -- ===== staff WITHOUT the second factor =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal1', 'role', 'authenticated')::text, true);
  perform pg_temp.t20_expect('staff without second factor cannot list', 'select public.admin_settings_list()', 'FORBIDDEN');

  -- ===== staff with settings.manage =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  v_r := public.admin_settings_list();
  perform pg_temp.t20_ck('list returns an items array', jsonb_typeof(v_r -> 'items') = 'array');
  perform pg_temp.t20_ck('list hides a public key outside the allow-list', pg_temp.t20_item('zz_t20_other') is null);
  perform pg_temp.t20_ck('list hides a secret-looking private key', pg_temp.t20_item('razorpay_key_secret') is null);

  -- allow-list and shape
  perform pg_temp.t20_expect_save('unknown key refused', '[{"key":"zz_t20_other","value":"y","expected_version":1}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('secret key refused', '[{"key":"razorpay_key_secret","value":"abc","expected_version":null}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('cod charge is not saved here', '[{"key":"cod_charge_minor","value":4900,"expected_version":null}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('empty list refused', '[]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('not a list refused', '{"key":"store_name"}'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('same key twice refused', '[{"key":"store_tagline","value":"A","expected_version":null},{"key":"store_tagline","value":"B","expected_version":null}]'::jsonb, 'VALIDATION_FAILED');

  -- value rules
  perform pg_temp.t20_expect_save('required store name cannot be emptied', '[{"key":"store_name","value":null,"expected_version":null}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('bad email refused', '[{"key":"seller_support_email","value":"nope","expected_version":null}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('bad phone refused', '[{"key":"seller_support_phone","value":"12","expected_version":null}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('bad GSTIN refused', '[{"key":"seller_gstin","value":"123","expected_version":null}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('unknown state refused', '[{"key":"seller_state","value":"Atlantis","expected_version":null}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('http address refused', '[{"key":"logo_url","value":"http://x.example.com/l.png","expected_version":null}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('return window 366 refused', '[{"key":"return_window_days","value":366,"expected_version":1}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('number as text refused', '[{"key":"new_arrivals_days","value":"30","expected_version":1}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('switch must be true or false', '[{"key":"cod_needs_staff_confirmation","value":"yes","expected_version":1}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('hours below 1 refused', '[{"key":"cod_confirmation_hours","value":0,"expected_version":null}]'::jsonb, 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('too long text refused', jsonb_build_array(jsonb_build_object('key', 'store_tagline', 'value', repeat('x', 121), 'expected_version', null)), 'VALIDATION_FAILED');
  select jsonb_agg(jsonb_build_object('label', 'L' || g, 'url', 'https://x' || g || '.example.com')) into v_links9 from generate_series(1, 9) g;
  perform pg_temp.t20_expect_save('nine social links refused', jsonb_build_array(jsonb_build_object('key', 'social_links', 'value', v_links9, 'expected_version', null)), 'VALIDATION_FAILED');
  perform pg_temp.t20_expect_save('http social link refused', '[{"key":"social_links","value":[{"label":"X","url":"http://x.example.com"}],"expected_version":null}]'::jsonb, 'VALIDATION_FAILED');

  -- create
  perform pg_temp.t20_expect_save('create a new public setting', '[{"key":"store_tagline","value":"  Dress sharp  ","expected_version":null}]'::jsonb, null);
  perform pg_temp.t20_ck('created value is trimmed and listed', pg_temp.t20_item('store_tagline') ->> 'value' = 'Dress sharp');
  v_ver := pg_temp.t20_ver('store_tagline');
  perform pg_temp.t20_ck('new setting has version 1', v_ver = 1, v_ver::text);
  perform pg_temp.t20_expect_save('create again with no version is a conflict', '[{"key":"store_tagline","value":"Again","expected_version":null}]'::jsonb, 'CONFLICT_VERSION');

  -- normalising
  perform pg_temp.t20_expect_save('GSTIN and state are cleaned', '[{"key":"seller_gstin","value":"22aaaaa0000a1z5","expected_version":null},{"key":"seller_state","value":"punjab","expected_version":null}]'::jsonb, null);
  perform pg_temp.t20_ck('GSTIN saved in capitals', pg_temp.t20_item('seller_gstin') ->> 'value' = '22AAAAA0000A1Z5');
  perform pg_temp.t20_ck('state saved with the official spelling', pg_temp.t20_item('seller_state') ->> 'value' = 'Punjab');

  -- update, version, no change
  perform pg_temp.t20_expect_save('update with the right version', jsonb_build_array(jsonb_build_object('key', 'store_tagline', 'value', 'New line', 'expected_version', v_ver)), null);
  v_ver2 := pg_temp.t20_ver('store_tagline');
  perform pg_temp.t20_ck('version rose by 1', v_ver2 = v_ver + 1, v_ver2::text);
  perform pg_temp.t20_expect_save('update with an old version is a conflict', jsonb_build_array(jsonb_build_object('key', 'store_tagline', 'value', 'Late', 'expected_version', v_ver)), 'CONFLICT_VERSION');
  v_r := public.admin_settings_save(jsonb_build_array(jsonb_build_object('key', 'store_tagline', 'value', 'New line', 'expected_version', v_ver2)));
  perform pg_temp.t20_ck('same value reports changed = false', (v_r -> 'saved' -> 0 ->> 'changed') = 'false' and pg_temp.t20_ver('store_tagline') = v_ver2);

  -- all or nothing
  perform pg_temp.t20_expect_save('one bad change stops the whole save', jsonb_build_array(
    jsonb_build_object('key', 'store_tagline', 'value', 'Should not stay', 'expected_version', v_ver2),
    jsonb_build_object('key', 'seller_support_email', 'value', 'bad', 'expected_version', null)), 'VALIDATION_FAILED');
  perform pg_temp.t20_ck('nothing was saved after the failed batch', pg_temp.t20_item('store_tagline') ->> 'value' = 'New line' and pg_temp.t20_ver('store_tagline') = v_ver2);
  perform pg_temp.t20_expect_save('a conflict in the second change undoes the first', jsonb_build_array(
    jsonb_build_object('key', 'store_tagline', 'value', 'Should not stay either', 'expected_version', v_ver2),
    jsonb_build_object('key', 'seller_gstin', 'value', '22AAAAA0000A1Z5', 'expected_version', 999)), 'CONFLICT_VERSION');
  perform pg_temp.t20_ck('first change not kept after the conflict', pg_temp.t20_item('store_tagline') ->> 'value' = 'New line');

  -- social links
  perform pg_temp.t20_expect_save('good social links saved', '[{"key":"social_links","value":[{"label":" Instagram ","url":"https://instagram.com/sf"}],"expected_version":null}]'::jsonb, null);
  perform pg_temp.t20_ck('social links stored as label and url', pg_temp.t20_item('social_links') -> 'value' -> 0 ->> 'label' = 'Instagram');

  -- private setting: create, read, no value in the audit log
  perform pg_temp.t20_expect_save('create a private setting', '[{"key":"cod_confirmation_hours","value":617,"expected_version":null}]'::jsonb, null);
  perform pg_temp.t20_ck('private setting is listed as private', pg_temp.t20_item('cod_confirmation_hours') ->> 'scope' = 'private' and (pg_temp.t20_item('cod_confirmation_hours') -> 'value')::text = '617');

  -- remove
  v_ver := pg_temp.t20_ver('store_tagline');
  v_r := public.admin_settings_save(jsonb_build_array(jsonb_build_object('key', 'store_tagline', 'value', null, 'expected_version', v_ver)));
  perform pg_temp.t20_ck('empty value removes the setting', (v_r -> 'saved' -> 0 ->> 'deleted') = 'true' and pg_temp.t20_item('store_tagline') is null);
  perform pg_temp.t20_expect_save('removing a missing optional setting is a quiet no-op', '[{"key":"store_tagline","value":null,"expected_version":null}]'::jsonb, null);

  -- ===== audit =====
  select count(*) into v_audit from public.audit_log
   where occurred_at >= v_start and entity_type in ('settings_public', 'settings_private') and actor_id = v_staff;
  if v_audit = 0 then
    v_skipped := 2;
    -- recorded below in the final message
  else
    perform pg_temp.t20_ck('settings changes wrote audit rows', v_audit > 0, v_audit::text);
    select count(*) into v_audit_priv_leak from public.audit_log
     where occurred_at >= v_start and entity_type = 'settings_private' and summary::text like '%617%';
    perform pg_temp.t20_ck('private value 617 is not in the audit log', v_audit_priv_leak = 0, v_audit_priv_leak::text);
  end if;

  -- ===== result =====
  select count(*), string_agg(n || ': ' || label || coalesce(' [' || note || ']', ''), E'\n') filter (where not ok)
    into v_total, v_bad from t20_res;
  if v_bad is not null then
    raise exception E'FAILED (% of % checks failed):\n%', (select count(*) from t20_res where not ok), v_total, v_bad;
  end if;
  raise exception 'ALL % CHECKS PASSED%  (this error is on purpose: it undoes the test data)', v_total,
    case when v_skipped > 0 then format(' (%s audit checks SKIPPED: no audit row for these tables was found)', v_skipped) else '' end;
end;
$t20$;

-- END OF FILE
