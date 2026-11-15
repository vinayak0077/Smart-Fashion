-- @path: supabase/tests/db/t08_admin_products.sql
-- Smart Fashion | Phase 8-B | test t08: admin product functions (permissions, save, version conflict, variants, duplicate,
-- status, safe delete, bulk, CSV import).
-- Run in the Supabase SQL Editor AFTER migrations 20261111000200_admin_product_rpcs.sql and 20261111000300_admin_product_import.sql.
-- Development project only. Needs one active staff member who may catalog.manage (your Owner) and at least one tax class.
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 31 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.

create or replace function pg_temp.t08_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

do $t08$
declare
  v_staff uuid;
  v_tax   uuid;
  v_res   text[] := '{}';
  v_err   text;
  v_n     integer;
  v_cat   uuid; v_cat2 uuid; v_col uuid;
  v_r     jsonb;
  v_p     uuid;
  v_ver   integer;
  v_var   uuid;
  v_dup   uuid;
  v_p2    uuid;
  v_fail  text;
  v_pay   jsonb;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'catalog.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with catalog.manage';
  end if;
  select t.id into v_tax from public.tax_classes t where t.is_active limit 1;
  if v_tax is null then
    raise exception 'SKIPPED: no active tax class';
  end if;

  -- fixtures (as the database owner)
  insert into public.categories (slug, name, is_demo) values ('zz-t08-cat', 'T08 cat', true) returning id into v_cat;
  insert into public.categories (slug, name, is_demo) values ('zz-t08-cat2', 'T08 cat 2', true) returning id into v_cat2;
  insert into public.collections (slug, name, type, is_demo) values ('zz-t08-col', 'T08 col', 'manual', true) returning id into v_col;

  v_pay := jsonb_build_object(
    'product', jsonb_build_object('slug', 'zz-t08-shirt', 'name', 'T08 shirt', 'status', 'draft', 'base_price_minor', 100000,
                                  'tax_class_id', v_tax),
    'category_ids', jsonb_build_array(v_cat),
    'collection_ids', jsonb_build_array(v_col),
    'colors', jsonb_build_array(jsonb_build_object('slug', 'navy', 'name', 'Navy'), jsonb_build_object('slug', 'red', 'name', 'Red')),
    'variants', jsonb_build_array(
      jsonb_build_object('color_slug', 'navy', 'size', 'M', 'sku', 'ZZ-T08-NAVY-M', 'opening_stock', 5),
      jsonb_build_object('color_slug', 'red',  'size', 'M', 'sku', 'ZZ-T08-RED-M',  'opening_stock', 0)),
    'images', jsonb_build_array(jsonb_build_object('path_480', 'products/zz-t08/a-480.webp', 'path_960', 'products/zz-t08/a-960.webp',
                                'path_1600', 'products/zz-t08/a-1600.webp', 'width', 480, 'height', 600, 'alt_text', 'Shirt')),
    'faqs', jsonb_build_array(jsonb_build_object('question', 'Q?', 'answer_md', 'A.')));

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t08_try(format('select public.admin_product_save(%L::jsonb)', v_pay));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 01 non-staff save: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t08_try(format('select public.admin_products_bulk(array[%L]::uuid[], %L, %L::jsonb)', gen_random_uuid(), 'archive', '{}'));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 02 non-staff bulk: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t08_try(format('select public.admin_products_import_commit(%L::jsonb)', '[]'));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 03 non-staff import: ' || coalesce(v_err, 'no error') end;

  -- ===== staff without a verified second factor =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal1', 'role', 'authenticated')::text, true);
  v_err := pg_temp.t08_try(format('select public.admin_product_save(%L::jsonb)', v_pay));
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 04 aal1 save: ' || coalesce(v_err, 'no error') end;

  -- ===== the staff member (aal2) =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  v_r := public.admin_product_save(v_pay);
  v_p := (v_r ->> 'id')::uuid;
  v_ver := (v_r ->> 'version')::integer;
  v_res := v_res || case when v_p is not null and (v_r ->> 'created')::boolean then 'ok' else 'FAIL 05 create' end;

  select count(*) into v_n from public.product_variants v where v.product_id = v_p;
  v_res := v_res || case when v_n = 2 then 'ok' else 'FAIL 06 two variants saved' end;

  select count(*) into v_n from public.inventory i join public.product_variants v on v.id = i.variant_id
   where v.product_id = v_p and v.sku = 'ZZ-T08-NAVY-M' and i.on_hand = 5;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 07 opening stock written' end;

  select count(*) into v_n from public.inventory_movements m join public.product_variants v on v.id = m.variant_id
   where v.product_id = v_p and m.reason = 'initial' and m.delta = 5;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 08 ledger row for opening stock' end;

  select (select count(*) from public.product_categories pc where pc.product_id = v_p and pc.category_id = v_cat)
       + (select count(*) from public.collection_products cp where cp.product_id = v_p and cp.collection_id = v_col)
       + (select count(*) from public.product_images i where i.product_id = v_p)
       + (select count(*) from public.faqs f where f.product_id = v_p) into v_n;
  v_res := v_res || case when v_n = 4 then 'ok' else 'FAIL 09 category, collection, picture and FAQ saved' end;

  -- update with the right version
  v_r := public.admin_product_save(jsonb_build_object('id', v_p, 'expected_version', v_ver,
           'product', jsonb_build_object('slug', 'zz-t08-shirt', 'name', 'T08 shirt v2', 'status', 'draft', 'base_price_minor', 110000, 'tax_class_id', v_tax)));
  select count(*) into v_n from public.products p where p.id = v_p and p.name = 'T08 shirt v2' and p.base_price_minor = 110000;
  v_res := v_res || case when v_n = 1 and (v_r ->> 'version')::integer > v_ver then 'ok' else 'FAIL 10 update bumps version' end;

  select count(*) into v_n from public.product_variants v where v.product_id = v_p;
  v_res := v_res || case when v_n = 2 then 'ok' else 'FAIL 11 sections left out are untouched' end;

  -- stale version
  v_err := pg_temp.t08_try(format('select public.admin_product_save(%L::jsonb)',
    jsonb_build_object('id', v_p, 'expected_version', v_ver,
      'product', jsonb_build_object('slug', 'zz-t08-shirt', 'name', 'stale', 'status', 'draft', 'base_price_minor', 1000))));
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' then 'ok' else 'FAIL 12 stale version refused: ' || coalesce(v_err, 'no error') end;

  -- rules
  v_err := pg_temp.t08_try(format('select public.admin_product_save(%L::jsonb)',
    jsonb_build_object('product', jsonb_build_object('slug', 'zz-t08-shirt', 'name', 'same slug', 'base_price_minor', 1000))));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%slug%' then 'ok' else 'FAIL 13 duplicate slug: ' || coalesce(v_err, 'no error') end;

  v_err := pg_temp.t08_try(format('select public.admin_product_save(%L::jsonb)',
    jsonb_build_object('product', jsonb_build_object('slug', 'zz-t08-other', 'name', 'other', 'base_price_minor', 1000),
      'colors', jsonb_build_array(jsonb_build_object('slug', 'navy', 'name', 'Navy')),
      'variants', jsonb_build_array(jsonb_build_object('color_slug', 'navy', 'size', 'S', 'sku', 'ZZ-T08-NAVY-M')))));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%SKU%' then 'ok' else 'FAIL 14 duplicate SKU: ' || coalesce(v_err, 'no error') end;

  v_err := pg_temp.t08_try(format('select public.admin_product_set_status(%L, %L, null)', v_p, 'published'));
  v_res := v_res || case when v_err is null then 'ok' else 'FAIL 15 publish a complete product: ' || v_err end;

  v_err := pg_temp.t08_try(format('select public.admin_product_save(%L::jsonb)',
    jsonb_build_object('product', jsonb_build_object('slug', 'zz-t08-notax', 'name', 'no tax', 'status', 'published', 'base_price_minor', 1000))));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%tax%' then 'ok' else 'FAIL 16 publish without tax class: ' || coalesce(v_err, 'no error') end;

  -- removing a variant that has stock history retires it (SKU freed); one without history is erased
  select v.id into v_var from public.product_variants v where v.product_id = v_p and v.sku = 'ZZ-T08-NAVY-M';
  select p.version into v_ver from public.products p where p.id = v_p;
  perform public.admin_product_save(jsonb_build_object('id', v_p, 'expected_version', v_ver,
    'product', jsonb_build_object('slug', 'zz-t08-shirt', 'name', 'T08 shirt v2', 'status', 'published', 'base_price_minor', 110000, 'tax_class_id', v_tax),
    'colors', jsonb_build_array(jsonb_build_object('slug', 'navy', 'name', 'Navy')),
    'variants', jsonb_build_array(jsonb_build_object('id', v_var, 'color_slug', 'navy', 'size', 'M', 'sku', 'ZZ-T08-NAVY-M'))));
  select count(*) into v_n from public.product_variants v where v.product_id = v_p;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 17 unlisted variant without history erased' end;
  select count(*) into v_n from public.product_colors c where c.product_id = v_p and c.slug = 'red';
  v_res := v_res || case when v_n = 0 then 'ok' else 'FAIL 18 unused colour erased' end;

  select p.version into v_ver from public.products p where p.id = v_p;
  perform public.admin_product_save(jsonb_build_object('id', v_p, 'expected_version', v_ver,
    'product', jsonb_build_object('slug', 'zz-t08-shirt', 'name', 'T08 shirt v2', 'status', 'draft', 'base_price_minor', 110000, 'tax_class_id', v_tax),
    'colors', jsonb_build_array(jsonb_build_object('slug', 'navy', 'name', 'Navy')),
    'variants', jsonb_build_array(jsonb_build_object('color_slug', 'navy', 'size', 'L', 'sku', 'ZZ-T08-NAVY-L'))));
  select count(*) into v_n from public.product_variants v where v.id = v_var and v.deleted_at is not null and v.sku like 'ZZ-T08-NAVY-M~del~%';
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 19 variant with stock history retired, SKU renamed' end;

  -- duplicate
  v_r := public.admin_product_duplicate(v_p);
  v_dup := (v_r ->> 'id')::uuid;
  select count(*) into v_n from public.products p where p.id = v_dup and p.status = 'draft' and p.slug like 'zz-t08-shirt-copy%';
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 20 duplicate is a draft with a new slug' end;
  select count(*) into v_n from public.product_variants v join public.inventory i on i.variant_id = v.id
   where v.product_id = v_dup and v.sku like '%-COPY%' and i.on_hand = 0;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 21 duplicate variants have new SKUs and no stock' end;

  -- status
  select p.version into v_ver from public.products p where p.id = v_dup;
  v_r := public.admin_product_set_status(v_dup, 'archived', v_ver);
  v_res := v_res || case when v_r ->> 'status' = 'archived' then 'ok' else 'FAIL 22 archive' end;
  v_err := pg_temp.t08_try(format('select public.admin_product_set_status(%L, %L, %s)', v_dup, 'draft', v_ver));
  v_res := v_res || case when v_err like 'CONFLICT_VERSION%' then 'ok' else 'FAIL 23 restore with old version refused: ' || coalesce(v_err, 'no error') end;

  -- delete: the duplicate has no history at all, so it is erased; the first product has a stock ledger, so it is hidden
  v_r := public.admin_product_delete(v_dup, null);
  select count(*) into v_n from public.products p where p.id = v_dup;
  v_res := v_res || case when v_n = 0 and v_r ->> 'mode' = 'hard' then 'ok' else 'FAIL 24 hard delete without history' end;
  v_r := public.admin_product_delete(v_p, null);
  select count(*) into v_n from public.products p where p.id = v_p and p.deleted_at is not null and p.status = 'archived';
  v_res := v_res || case when v_n = 1 and v_r ->> 'mode' = 'soft' then 'ok' else 'FAIL 25 soft delete when the ledger points at it: ' || coalesce(v_r::text, 'null') end;

  -- bulk (new products made by the function)
  v_r := public.admin_product_save(jsonb_build_object('product', jsonb_build_object('slug', 'zz-t08-bulk', 'name', 'T08 bulk', 'status', 'draft',
           'base_price_minor', 100000, 'tax_class_id', v_tax),
           'colors', jsonb_build_array(jsonb_build_object('slug', 'navy', 'name', 'Navy')),
           'variants', jsonb_build_array(jsonb_build_object('color_slug', 'navy', 'size', 'M', 'sku', 'ZZ-T08-BULK-M'))));
  v_p2 := (v_r ->> 'id')::uuid;
  perform public.admin_products_bulk(array[v_p2], 'price_change', jsonb_build_object('direction', 'decrease', 'percent', 10));
  select count(*) into v_n from public.products p where p.id = v_p2 and p.base_price_minor = 90000;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 26 bulk price -10 percent' end;
  perform public.admin_products_bulk(array[v_p2], 'set_sale', jsonb_build_object('percent', 25, 'sale_start', now()::text, 'sale_end', (now() + interval '1 day')::text));
  select count(*) into v_n from public.products p where p.id = v_p2 and p.sale_price_minor = 67500;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 27 bulk sale 25 percent' end;
  v_err := pg_temp.t08_try(format('select public.admin_products_bulk(array[%L]::uuid[], %L, %L::jsonb)', v_p2, 'price_change',
    jsonb_build_object('direction', 'decrease', 'percent', 80)));
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 28 price that would pass the sale price refused: ' || coalesce(v_err, 'no error') end;
  perform public.admin_products_bulk(array[v_p2], 'set_category', jsonb_build_object('category_id', v_cat2));
  select count(*) into v_n from public.product_categories pc where pc.product_id = v_p2 and pc.category_id = v_cat2;
  v_res := v_res || case when v_n = 1 then 'ok' else 'FAIL 29 bulk set category' end;

  -- CSV import: a bad row changes nothing; good rows create the product
  v_r := public.admin_products_import_commit(jsonb_build_array(
    jsonb_build_object('row', 2, 'product_slug', 'zz-t08-imp', 'product_name', 'Imp', 'category_slug', 'zz-no-such-category', 'base_price_minor', 5000,
                       'status', 'draft', 'color', 'Blue', 'size', 'M', 'sku', 'ZZ-T08-IMP-M', 'on_hand', 3)));
  select count(*) into v_n from public.products p where p.slug = 'zz-t08-imp';
  v_res := v_res || case when v_n = 0 and not (v_r ->> 'ok')::boolean then 'ok' else 'FAIL 30a bad import row refused, nothing created' end;
  v_r := public.admin_products_import_commit(jsonb_build_array(
    jsonb_build_object('row', 2, 'product_slug', 'zz-t08-imp', 'product_name', 'Imp', 'category_slug', 'zz-t08-cat', 'base_price_minor', 5000,
                       'status', 'draft', 'color', 'Blue', 'size', 'M', 'sku', 'ZZ-T08-IMP-M', 'on_hand', 3),
    jsonb_build_object('row', 3, 'product_slug', 'zz-t08-imp', 'product_name', 'Imp', 'category_slug', 'zz-t08-cat', 'base_price_minor', 5000,
                       'status', 'draft', 'color', 'Blue', 'size', 'L', 'sku', 'ZZ-T08-IMP-L', 'on_hand', 0)));
  select count(*) into v_n from public.product_variants v join public.products p on p.id = v.product_id where p.slug = 'zz-t08-imp';
  v_res := v_res || case when (v_r ->> 'ok')::boolean and v_n = 2 and (v_r ->> 'products')::integer = 1 then 'ok' else 'FAIL 30b good import: ' || v_r::text end;

  execute 'reset role';

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t08$;

-- END OF FILE
