-- @path: supabase/tests/db/t09_admin_inventory.sql
-- Smart Fashion | Phase 8-C | test t09: admin inventory functions (permissions, add/remove/set, never below reserved,
-- reasons, stock clash, threshold, list/filter/sort/paging, history, stockout report, history cannot be changed).
-- Run in the Supabase SQL Editor AFTER migration 20261111000400_admin_inventory_rpcs.sql.
-- Development project only. Needs one active staff member who may inventory.manage (your Owner).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 29 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.

create or replace function pg_temp.t09_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

do $t09$
declare
  v_staff uuid;
  v_res   text[] := '{}';
  v_err   text;
  v_n     integer;
  v_r     jsonb;
  v_p     uuid;
  v_col   uuid;
  v_v1    uuid;
  v_v2    uuid;
  v_fail  text;
  v_txt   text;
  v_rt    text;
  v_actor uuid;
  v_led   text;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'inventory.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with inventory.manage';
  end if;

  -- fixtures (as the database owner): one product, one colour, two sizes with stock and an opening ledger row each
  insert into public.products (slug, name, status, base_price_minor, is_demo) values ('zz-t09-shirt', 'T09 shirt', 'draft', 100000, true) returning id into v_p;
  insert into public.product_colors (product_id, slug, name, is_demo) values (v_p, 'navy', 'Navy', true) returning id into v_col;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_p, v_col, 'ZZ-T09-NAVY-M', 'M', true) returning id into v_v1;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_p, v_col, 'ZZ-T09-NAVY-L', 'L', true) returning id into v_v2;
  insert into public.inventory (variant_id, on_hand, reserved, low_stock_threshold, is_demo) values (v_v1, 10, 3, 5, true), (v_v2, 5, 0, 5, true);
  insert into public.inventory_movements (variant_id, delta, reason, note, is_demo) values (v_v1, 10, 'initial', 't09 opening', true), (v_v2, 5, 'initial', 't09 opening', true);

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t09_try(format('select public.admin_inventory_adjust(%L::uuid, ''add'', 1, ''restock'')', v_v1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff adjust refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t09_try('select public.admin_inventory_list(''{}''::jsonb)');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 non-staff list refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t09_try(format('select public.admin_inventory_history(%L::uuid)', v_v1));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 3 non-staff history refused: ' || coalesce(v_err, 'no error') end;

  -- ===== staff with inventory.manage =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- 4 add
  v_r := public.admin_inventory_adjust(v_v1, 'add', 5, 'restock', 'new delivery');
  select m.reason, m.reference_type, m.actor_id into v_led, v_rt, v_actor
  from public.inventory_movements m where m.variant_id = v_v1 order by m.id desc limit 1;
  v_res := v_res || case when (v_r ->> 'on_hand')::int = 15 and (v_r ->> 'delta')::int = 5 and v_led = 'adjustment'
                          and v_rt = 'admin_restock' and v_actor = v_staff
                         then 'ok' else 'FAIL 4 add 5 restock: ' || v_r::text || ' / ' || coalesce(v_led, '-') || ' / ' || coalesce(v_rt, '-') end;

  -- 5 remove (damaged -> ledger reason damage)
  v_r := public.admin_inventory_adjust(v_v1, 'remove', 2, 'damaged');
  select m.reason into v_led from public.inventory_movements m where m.variant_id = v_v1 order by m.id desc limit 1;
  v_res := v_res || case when (v_r ->> 'on_hand')::int = 13 and (v_r ->> 'delta')::int = -2 and v_led = 'damage'
                         then 'ok' else 'FAIL 5 remove 2 damaged: ' || v_r::text || ' / ' || coalesce(v_led, '-') end;

  -- 6 set a counted number (correction)
  v_r := public.admin_inventory_adjust(v_v1, 'set', 20, 'correction');
  select m.reason into v_led from public.inventory_movements m where m.variant_id = v_v1 order by m.id desc limit 1;
  v_res := v_res || case when (v_r ->> 'on_hand')::int = 20 and (v_r ->> 'delta')::int = 7 and v_led = 'correction'
                         then 'ok' else 'FAIL 6 set 20 correction: ' || v_r::text || ' / ' || coalesce(v_led, '-') end;

  -- 7 never below the reserved units (reserved = 3)
  v_err := pg_temp.t09_try(format('select public.admin_inventory_adjust(%L::uuid, ''set'', 2, ''correction'')', v_v1));
  select i.on_hand into v_n from public.inventory i where i.variant_id = v_v1;
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' and v_n = 20 then 'ok' else 'FAIL 7 below reserved refused and stock unchanged: ' || coalesce(v_err, 'no error') end;

  -- 8 cannot remove more than on hand
  v_err := pg_temp.t09_try(format('select public.admin_inventory_adjust(%L::uuid, ''remove'', 100, ''lost'')', v_v1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 8 remove more than on hand refused: ' || coalesce(v_err, 'no error') end;

  -- 9 reason "other" needs a note
  v_err := pg_temp.t09_try(format('select public.admin_inventory_adjust(%L::uuid, ''add'', 1, ''other'')', v_v1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 9 "other" without a note refused: ' || coalesce(v_err, 'no error') end;

  -- 10 reason "other" with a note works
  v_r := public.admin_inventory_adjust(v_v1, 'add', 1, 'other', 'found in the back room');
  select m.reference_type, m.note into v_rt, v_txt from public.inventory_movements m where m.variant_id = v_v1 order by m.id desc limit 1;
  v_res := v_res || case when (v_r ->> 'on_hand')::int = 21 and v_rt = 'admin_other' and v_txt = 'found in the back room'
                         then 'ok' else 'FAIL 10 "other" with a note: ' || v_r::text end;

  -- 11 unknown reason
  v_err := pg_temp.t09_try(format('select public.admin_inventory_adjust(%L::uuid, ''add'', 1, ''because'')', v_v1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 11 unknown reason refused: ' || coalesce(v_err, 'no error') end;

  -- 12 setting the same number is refused
  v_err := pg_temp.t09_try(format('select public.admin_inventory_adjust(%L::uuid, ''set'', 21, ''correction'')', v_v1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 12 same number refused: ' || coalesce(v_err, 'no error') end;

  -- 13 stock clash: wrong expected number refused, right one accepted
  v_err := pg_temp.t09_try(format('select public.admin_inventory_adjust(%L::uuid, ''add'', 1, ''restock'', null, 5)', v_v1));
  v_r := public.admin_inventory_adjust(v_v1, 'add', 1, 'restock', null, 21);
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' and (v_r ->> 'on_hand')::int = 22
                         then 'ok' else 'FAIL 13 stock clash: ' || coalesce(v_err, 'no error') || ' / ' || v_r::text end;

  -- 14 zero units to add or remove is refused
  v_err := pg_temp.t09_try(format('select public.admin_inventory_adjust(%L::uuid, ''add'', 0, ''restock'')', v_v1));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 14 add 0 refused: ' || coalesce(v_err, 'no error') end;

  -- 15 threshold: bad value refused, good value saved
  v_err := pg_temp.t09_try(format('select public.admin_inventory_set_threshold(%L::uuid, -1)', v_v1));
  v_r := public.admin_inventory_set_threshold(v_v1, 30);
  select i.low_stock_threshold into v_n from public.inventory i where i.variant_id = v_v1;
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' and v_n = 30 and (v_r ->> 'low_stock_threshold')::int = 30
                         then 'ok' else 'FAIL 15 threshold: ' || coalesce(v_err, 'no error') || ' / ' || v_n::text end;

  -- 16 list: search finds both sizes; both are "low" (v1: available 19 <= 30, v2: available 5 <= 5)
  v_r := public.admin_inventory_list('{"search":"zz-t09","filter":"low"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 2 and (v_r -> 'counts' ->> 'all')::int = 2 and (v_r -> 'counts' ->> 'low')::int = 2
                         then 'ok' else 'FAIL 16 list low: ' || v_r::text end;

  -- 17 remove everything of the second size: it is "out"
  perform public.admin_inventory_adjust(v_v2, 'remove', 5, 'lost');
  v_r := public.admin_inventory_list('{"search":"zz-t09","filter":"out"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 1 and v_r -> 'rows' -> 0 ->> 'sku' = 'ZZ-T09-NAVY-L' and v_r -> 'rows' -> 0 ->> 'status' = 'out'
                         then 'ok' else 'FAIL 17 list out: ' || v_r::text end;

  -- 18 threshold 0 turns the low-stock warning off
  perform public.admin_inventory_set_threshold(v_v1, 0);
  v_r := public.admin_inventory_list('{"search":"zz-t09","filter":"low"}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 0 then 'ok' else 'FAIL 18 threshold 0 = no warning: ' || v_r::text end;

  -- 19 stockout report: the second size runs out a second time -> the product shows 2 stockouts
  perform public.admin_inventory_adjust(v_v2, 'add', 4, 'restock');
  perform public.admin_inventory_adjust(v_v2, 'remove', 4, 'damaged');
  v_r := public.admin_inventory_stockouts(30, 2, 50);
  select count(*) into v_n from jsonb_array_elements(v_r) e where e ->> 'product_slug' = 'zz-t09-shirt' and (e ->> 'stockouts')::int = 2 and (e ->> 'out_now')::int = 1;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 19 stockout report: ' || v_r::text end;

  -- 20 unknown filter, 21 unknown sort
  v_err := pg_temp.t09_try('select public.admin_inventory_list(''{"filter":"x"}''::jsonb)');
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 20 unknown filter refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t09_try('select public.admin_inventory_list(''{"sort":"x"}''::jsonb)');
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 21 unknown sort refused: ' || coalesce(v_err, 'no error') end;

  -- 22 sort by available, biggest first
  v_r := public.admin_inventory_list('{"search":"zz-t09","sort":"available","direction":"desc"}'::jsonb);
  v_res := v_res || case when v_r -> 'rows' -> 0 ->> 'sku' = 'ZZ-T09-NAVY-M' and (v_r -> 'rows' -> 0 ->> 'available')::int = 19
                         then 'ok' else 'FAIL 22 sort by available: ' || v_r::text end;

  -- 23 paging: page 2 of size 1
  v_r := public.admin_inventory_list('{"search":"zz-t09","page":2,"page_size":1}'::jsonb);
  v_res := v_res || case when (v_r ->> 'total')::int = 2 and jsonb_array_length(v_r -> 'rows') = 1 then 'ok' else 'FAIL 23 paging: ' || v_r::text end;

  -- 24 history of the first size: opening + 6 changes, newest first
  v_r := public.admin_inventory_history(v_v1, 1, 20);
  v_res := v_res || case when (v_r ->> 'total')::int = 6 and v_r -> 'rows' -> 0 ->> 'reason_key' = 'restock'
                          and (v_r -> 'variant' ->> 'available')::int = 19
                         then 'ok' else 'FAIL 24 history: ' || v_r::text end;

  -- 25 history of an unknown size
  v_err := pg_temp.t09_try(format('select public.admin_inventory_history(%L::uuid)', gen_random_uuid()));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 25 unknown size: ' || coalesce(v_err, 'no error') end;

  -- 26 the history cannot be edited, 27 stock cannot be written directly
  v_err := pg_temp.t09_try(format('update public.inventory_movements set note = ''x'' where variant_id = %L::uuid', v_v1));
  v_res := v_res || case when v_err is not null then 'ok' else 'FAIL 26 history edit refused' end;
  v_err := pg_temp.t09_try(format('update public.inventory set on_hand = 999 where variant_id = %L::uuid', v_v1));
  v_res := v_res || case when v_err is not null then 'ok' else 'FAIL 27 direct stock write refused' end;

  -- 28 stock may go down to exactly the reserved units (3)
  v_r := public.admin_inventory_adjust(v_v1, 'set', 3, 'correction');
  v_res := v_res || case when (v_r ->> 'on_hand')::int = 3 and (v_r ->> 'available')::int = 0 then 'ok' else 'FAIL 28 down to reserved: ' || v_r::text end;

  execute 'reset role';

  -- 29 the changes were written to the audit log (column name "action" assumed)
  begin
    select count(*) into v_n from public.audit_log a where a.action = 'inventory.adjust';
  exception when others then
    v_n := -1;
  end;
  v_res := v_res || case when v_n >= 1 then 'ok' else 'FAIL 29 audit log rows for inventory.adjust: ' || v_n::text end;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t09$;

-- END OF FILE
