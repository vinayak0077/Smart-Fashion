-- @path: supabase/tests/db/t07_admin_catalog.sql
-- Smart Fashion | Phase 8-A | test t07: admin catalog functions (permissions, two levels, safe delete, alias guard).
-- Run in the Supabase SQL Editor AFTER migration 20261111000100_admin_catalog_rpcs.sql. Development project only.
-- Needs one active staff member who may catalog.manage and content.manage (your Owner).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 24 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.

create or replace function pg_temp.t07_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

do $t07$
declare
  v_staff uuid;
  v_res   text[] := '{}';
  v_err   text;
  v_n     integer;
  v_t1 uuid; v_t2 uuid; v_k uuid; v_p uuid; v_m uuid; v_alias uuid;
  v_menu uuid; v_i1 uuid; v_i2 uuid; v_i3 uuid;
  v_fail  text;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'catalog.manage')
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'content.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with catalog.manage and content.manage';
  end if;

  -- fixtures (as the database owner)
  insert into public.categories (slug, name, is_demo) values ('zz-t07-top-1', 'T07 top 1', true) returning id into v_t1;
  insert into public.categories (slug, name, is_demo) values ('zz-t07-top-2', 'T07 top 2', true) returning id into v_t2;
  insert into public.categories (slug, name, parent_id, is_demo) values ('zz-t07-kid', 'T07 kid', v_t1, true) returning id into v_k;
  insert into public.products (slug, name, base_price_minor, is_demo) values ('zz-t07-product', 'T07 product', 1000, true) returning id into v_p;
  insert into public.collections (slug, name, type, is_demo) values ('zz-t07-manual', 'T07 manual', 'manual', true) returning id into v_m;
  select c.id into v_alias from public.collections c where c.slug = 'sale';
  if v_alias is null then
    insert into public.collections (slug, name, type, is_demo) values ('sale', 'Sale', 'auto_sale', true) returning id into v_alias;
  end if;
  insert into public.navigation_menus (key, name, is_demo) values ('zz_t07', 'T07 menu', true) returning id into v_menu;
  insert into public.navigation_items (menu_id, label, link_url, sort_order, is_demo) values (v_menu, 'One', '/one', 0, true) returning id into v_i1;
  insert into public.navigation_items (menu_id, label, link_url, sort_order, is_demo) values (v_menu, 'Two', '/two', 1, true) returning id into v_i2;
  insert into public.navigation_items (menu_id, parent_id, label, link_url, sort_order, is_demo) values (v_menu, v_i1, 'Three', '/three', 0, true) returning id into v_i3;

  -- ===== a person who is NOT staff (random id) =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t07_try('select * from public.admin_catalog_usage()');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 01 non-staff usage: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t07_try(format('select public.admin_categories_reorder(%L::jsonb)', jsonb_build_array(jsonb_build_object('id', v_t1, 'sort_order', 1))));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 02 non-staff reorder: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t07_try(format('select public.admin_category_delete(%L)', v_t2));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 03 non-staff delete: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t07_try(format('select public.admin_navigation_items_reorder(%L, %L::jsonb)', v_menu, jsonb_build_array(jsonb_build_object('id', v_i1, 'sort_order', 1))));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 04 non-staff menu reorder: ' || coalesce(v_err, 'no error') end;

  -- ===== staff without a verified second factor (aal1) =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal1', 'role', 'authenticated')::text, true);
  v_err := pg_temp.t07_try('select * from public.admin_catalog_usage()');
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 05 aal1 usage: ' || coalesce(v_err, 'no error') end;

  -- ===== the staff member (aal2) =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  select count(*) into v_n from public.admin_catalog_usage() u where u.kind = 'category' and u.id = v_t1 and u.child_count = 1 and u.product_count = 0;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 06 usage counts the child' end;

  perform public.admin_categories_reorder(jsonb_build_array(
    jsonb_build_object('id', v_t1, 'sort_order', 5), jsonb_build_object('id', v_t2, 'sort_order', 1)));
  select count(*) into v_n from public.categories c where (c.id = v_t1 and c.sort_order = 5) or (c.id = v_t2 and c.sort_order = 1);
  v_res := v_res || case when v_n = 2 then 'ok' else 'FAIL 07 reorder applied' end;

  v_err := pg_temp.t07_try(format('select public.admin_categories_reorder(%L::jsonb)', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'sort_order', 1))));
  v_res := v_res || case when v_err like 'NOT_FOUND%' then 'ok' else 'FAIL 08 unknown id: ' || coalesce(v_err, 'no error') end;

  perform public.admin_categories_reorder(jsonb_build_array(jsonb_build_object('id', v_k, 'parent_id', v_t2, 'sort_order', 0)));
  select count(*) into v_n from public.categories c where c.id = v_k and c.parent_id = v_t2;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 09 move child to another parent' end;

  -- move a parent and its child in ONE request (child goes to the top first, then the parent becomes a child)
  perform public.admin_categories_reorder(jsonb_build_array(
    jsonb_build_object('id', v_t2, 'parent_id', v_t1, 'sort_order', 0),
    jsonb_build_object('id', v_k,  'parent_id', null,  'sort_order', 7)));
  select count(*) into v_n from public.categories c where (c.id = v_t2 and c.parent_id = v_t1) or (c.id = v_k and c.parent_id is null);
  v_res := v_res || case when v_n = 2 then 'ok' else 'FAIL 10 move parent and child together' end;

  v_err := pg_temp.t07_try(format('select public.admin_categories_reorder(%L::jsonb)', jsonb_build_array(jsonb_build_object('id', v_k, 'parent_id', v_t2, 'sort_order', 0))));
  v_res := v_res || case when v_err like '%two levels%' then 'ok' else 'FAIL 11 third level blocked: ' || coalesce(v_err, 'no error') end;

  v_err := pg_temp.t07_try(format('select public.admin_category_delete(%L)', v_t1));
  v_res := v_res || case when v_err like '%sub-categories%' then 'ok' else 'FAIL 12 delete with children blocked: ' || coalesce(v_err, 'no error') end;

  perform public.admin_category_products_set(v_k, array[v_p]);
  select count(*) into v_n from public.admin_catalog_usage() u where u.kind = 'category' and u.id = v_k and u.product_count = 1;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 13 product assigned and counted' end;

  v_err := pg_temp.t07_try(format('select public.admin_category_delete(%L)', v_k));
  v_res := v_res || case when v_err like '%product(s)%' then 'ok' else 'FAIL 14 delete with products blocked: ' || coalesce(v_err, 'no error') end;

  perform public.admin_category_products_set(v_k, '{}'::uuid[]);
  perform public.admin_category_delete(v_k);
  select count(*) into v_n from public.categories c where c.id = v_k;
  v_res := v_res || case when v_n = 0 then 'ok' else 'FAIL 15 delete after removing products' end;

  -- collections
  perform public.admin_collection_products_set(v_m, array[v_p, v_p]);
  select count(*) into v_n from public.collection_products cp where cp.collection_id = v_m and cp.product_id = v_p;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 16 manual collection assignment (duplicates removed)' end;

  v_err := pg_temp.t07_try(format('select public.admin_collection_products_set(%L, array[%L]::uuid[])', v_alias, v_p));
  v_res := v_res || case when v_err like '%manual%' then 'ok' else 'FAIL 17 auto collection refuses hand-picked products: ' || coalesce(v_err, 'no error') end;

  v_err := pg_temp.t07_try(format('select public.admin_collection_delete(%L)', v_m));
  v_res := v_res || case when v_err like '%product(s)%' then 'ok' else 'FAIL 18 collection delete with products blocked: ' || coalesce(v_err, 'no error') end;

  v_err := pg_temp.t07_try(format('update public.collections set slug = %L where id = %L', 'zz-t07-renamed', v_alias));
  v_res := v_res || case when v_err like '%cannot be changed%' then 'ok' else 'FAIL 19 alias slug locked: ' || coalesce(v_err, 'no error') end;

  v_err := pg_temp.t07_try(format('select public.admin_collection_delete(%L)', v_alias));
  v_res := v_res || case when v_err like '%cannot be deleted%' then 'ok' else 'FAIL 20 alias delete blocked: ' || coalesce(v_err, 'no error') end;

  perform public.admin_collections_reorder(jsonb_build_array(jsonb_build_object('id', v_m, 'sort_order', 9)));
  select count(*) into v_n from public.collections c where c.id = v_m and c.sort_order = 9;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 21 collection reorder' end;

  perform public.admin_collection_products_set(v_m, '{}'::uuid[]);
  perform public.admin_collection_delete(v_m);
  select count(*) into v_n from public.collections c where c.id = v_m;
  v_res := v_res || case when v_n = 0 then 'ok' else 'FAIL 22 collection delete after removing products' end;

  -- navigation: move Two under One (fine), then One under Two (One has a child => third level)
  perform public.admin_navigation_items_reorder(v_menu, jsonb_build_array(jsonb_build_object('id', v_i2, 'parent_id', v_i1, 'sort_order', 1)));
  select count(*) into v_n from public.navigation_items i where i.id = v_i2 and i.parent_id = v_i1;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 23 menu item moved under another' end;

  v_err := pg_temp.t07_try(format('select public.admin_navigation_items_reorder(%L, %L::jsonb)', v_menu, jsonb_build_array(jsonb_build_object('id', v_i1, 'parent_id', v_i2, 'sort_order', 0))));
  v_res := v_res || case when v_err like '%two levels%' then 'ok' else 'FAIL 24 menu third level blocked: ' || coalesce(v_err, 'no error') end;

  execute 'reset role';

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t07$;

-- END OF FILE
