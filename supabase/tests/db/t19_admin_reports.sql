-- @path: supabase/tests/db/t19_admin_reports.sql
-- Smart Fashion | Phase 8-M | test t19: admin_report_get (permission, bad values refused, counted-order rules, demo rows left out,
-- each of the 12 reports returns the right rows).
-- Run in the Supabase SQL Editor AFTER migration 20261111001400_admin_reports_rpcs.sql.
-- Development project only. Needs one active staff member who may analytics.view (your Owner).
-- All test data sits in March 2001 (orders ZZT19-A to ZZT19-G), so your real data cannot disturb it. Everything is undone at
-- the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 33 CHECKS PASSED" (fewer if a SKIPPED note is shown). If it starts with "FAILED",
--   copy the WHOLE message to Claude.
-- GUESSES to check if it fails: that the test rows below can be inserted directly (refunds, coupon_redemptions, return_requests,
-- payments, products, categories, product_colors, product_variants, inventory); a group that cannot be inserted is skipped and
-- its checks are counted as SKIPPED in the final message. Acquisition only checks the shape (no customer account can be made
-- in 2001 without a sign-in).

create or replace function pg_temp.t19_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

create or replace function pg_temp.t19_rep(p_report text, p_from text, p_to text, p_grouping text, p_demo boolean) returns jsonb
language sql as $f$
  select public.admin_report_get(p_report, jsonb_build_object('from', p_from, 'to', p_to, 'grouping', p_grouping, 'include_demo', p_demo)) -> 'rows'
$f$;

create or replace function pg_temp.t19_row(p_rows jsonb, p_key text, p_val text) returns jsonb
language sql as $f$
  select e from jsonb_array_elements(p_rows) as e where e ->> p_key = p_val limit 1
$f$;

do $t19$
declare
  v_staff   uuid;
  v_nostaff uuid;
  v_non     uuid := gen_random_uuid();
  v_res     text[] := '{}';
  v_err     text;
  v_r       jsonb;
  v_x       jsonb;
  v_skipped integer := 0;
  v_fail    text;
  v_oa uuid := gen_random_uuid();  v_ob uuid := gen_random_uuid();  v_oc uuid := gen_random_uuid();
  v_od uuid := gen_random_uuid();  v_oe uuid := gen_random_uuid();  v_of uuid := gen_random_uuid();
  v_og uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();  v_p2 uuid := gen_random_uuid();
  v_c1 uuid := gen_random_uuid();  v_c2 uuid := gen_random_uuid();
  v_col uuid := gen_random_uuid();
  v_v1 uuid := gen_random_uuid();  v_v2 uuid := gen_random_uuid();  v_v3 uuid := gen_random_uuid();
  v_cp uuid := gen_random_uuid();
  v_ok_refund boolean := true;
  v_ok_coupon boolean := true;
  v_ok_return boolean := true;
  v_ok_pay    boolean := true;
  v_ok_stock  boolean := true;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'analytics.view')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with analytics.view';
  end if;
  select sm.user_id into v_nostaff
  from public.staff_members sm
  where sm.is_active
    and not exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'analytics.view')
  limit 1;

  -- ===== test data (made as the database owner; undone at the end) =====
  insert into public.orders (id, order_number, customer_name, contact_email, contact_phone, idempotency_key, order_status,
                             payment_status, payment_method, subtotal_minor, discount_total_minor, total_minor, shipping_address,
                             placed_at, cancelled_at, coupon_code, is_demo)
  values
    (v_oa, 'ZZT19-A', 'ZZT19 A', 'zzt19a@example.com', '9999999901', gen_random_uuid(), 'delivered', 'paid', 'online', 100000, 0, 100000, '{}'::jsonb, '2001-03-05 10:00:00+05:30', null, null, false),
    (v_ob, 'ZZT19-B', 'ZZT19 B', 'zzt19b@example.com', '9999999902', gen_random_uuid(), 'confirmed', 'paid', 'cod', 55000, 5000, 50000, '{}'::jsonb, '2001-03-05 15:00:00+05:30', null, 'ZZT19CODE', false),
    (v_oc, 'ZZT19-C', 'ZZT19 C', 'zzt19c@example.com', '9999999903', gen_random_uuid(), 'cancelled', 'refunded', 'online', 20000, 0, 20000, '{}'::jsonb, '2001-03-06 09:00:00+05:30', '2001-03-07 12:00:00+05:30', null, false),
    (v_od, 'ZZT19-D', 'ZZT19 D', 'zzt19d@example.com', '9999999904', gen_random_uuid(), 'awaiting_confirmation', 'unpaid', 'cod', 10000, 0, 10000, '{}'::jsonb, '2001-03-06 11:00:00+05:30', null, null, false),
    (v_oe, 'ZZT19-E', 'ZZT19 E demo', 'zzt19e@example.com', '9999999905', gen_random_uuid(), 'delivered', 'paid', 'online', 70000, 0, 70000, '{}'::jsonb, '2001-03-08 10:00:00+05:30', null, null, true),
    (v_of, 'ZZT19-F', 'ZZT19 A again', 'zzt19a@example.com', '9999999901', gen_random_uuid(), 'delivered', 'paid', 'cod', 40000, 0, 40000, '{}'::jsonb, '2001-03-20 10:00:00+05:30', null, null, false),
    (v_og, 'ZZT19-G', 'ZZT19 G', 'zzt19g@example.com', '9999999907', gen_random_uuid(), 'confirmed', 'paid', 'online', 30000, 0, 30000, '{}'::jsonb, '2001-03-20 12:00:00+05:30', null, null, false);

  insert into public.products (id, slug, name, base_price_minor)
  values (v_p1, 'zzt19-shirt', 'ZZT19 Shirt', 30000), (v_p2, 'zzt19-jeans', 'ZZT19 Jeans', 40000);

  insert into public.order_items (order_id, product_id, product_name, sku, color, size, unit_price_minor, quantity, line_subtotal_minor, is_demo)
  values
    (v_oa, v_p1, 'ZZT19 Shirt', 'ZZT19-S1', 'Black', 'M', 30000, 2, 60000, false),
    (v_oa, v_p2, 'ZZT19 Jeans', 'ZZT19-J1', 'Blue', '32', 40000, 1, 40000, false),
    (v_ob, v_p1, 'ZZT19 Shirt', 'ZZT19-S1', 'Black', 'M', 55000, 1, 55000, false),
    (v_oc, v_p2, 'ZZT19 Jeans', 'ZZT19-J1', 'Blue', '32', 20000, 1, 20000, false),
    (v_od, v_p1, 'ZZT19 Shirt', 'ZZT19-S1', 'Black', 'M', 10000, 1, 10000, false),
    (v_oe, v_p1, 'ZZT19 Shirt', 'ZZT19-S1', 'Black', 'M', 70000, 1, 70000, true),
    (v_of, v_p2, 'ZZT19 Jeans', 'ZZT19-J1', 'Blue', '32', 40000, 1, 40000, false),
    (v_og, v_p2, 'ZZT19 Jeans', 'ZZT19-J1', 'Blue', '32', 30000, 1, 30000, false);

  insert into public.categories (id, slug, name) values (v_c1, 'zzt19-cat-one', 'ZZT19 Cat One'), (v_c2, 'zzt19-cat-two', 'ZZT19 Cat Two');
  insert into public.product_categories (product_id, category_id) values (v_p1, v_c1), (v_p2, v_c1), (v_p2, v_c2);

  begin
    insert into public.refunds (order_id, amount_minor, status, processed_at, idempotency_key)
    values (v_oa, 15000, 'processed', '2001-03-10 10:00:00+05:30', gen_random_uuid()),
           (v_oc, 20000, 'processed', '2001-03-08 10:00:00+05:30', gen_random_uuid());
    insert into public.refunds (order_id, amount_minor, status, idempotency_key)
    values (v_oa, 9999, 'pending', gen_random_uuid());
  exception when others then
    v_ok_refund := false;
  end;

  begin
    insert into public.coupons (id, code, discount_type, discount_value) values (v_cp, 'ZZT19CODE', 'fixed', 5000);
    insert into public.coupon_redemptions (coupon_id, order_id, status, discount_minor, redeemed_at)
    values (v_cp, v_ob, 'redeemed', 5000, '2001-03-05 15:00:00+05:30');
  exception when others then
    v_ok_coupon := false;
  end;

  begin
    insert into public.return_requests (order_id, request_type, idempotency_key, created_at)
    values (v_oa, 'return', gen_random_uuid(), '2001-03-06 10:00:00+05:30');
  exception when others then
    v_ok_return := false;
  end;

  begin
    insert into public.payments (order_id, provider, method, status, amount_minor, created_at)
    values (v_oc, 'razorpay', 'card', 'failed', 20000, '2001-03-06 09:05:00+05:30');
  exception when others then
    v_ok_pay := false;
  end;

  begin
    insert into public.product_colors (id, product_id, slug, name) values (v_col, v_p1, 'zzt19-black', 'ZZT19 Black');
    insert into public.product_variants (id, product_id, color_id, sku, size)
    values (v_v1, v_p1, v_col, 'ZZT19-LOW', 'M'), (v_v2, v_p1, v_col, 'ZZT19-OK', 'L'), (v_v3, v_p1, v_col, 'ZZT19-DEMO', 'S');
    insert into public.inventory (variant_id, on_hand, reserved, low_stock_threshold, is_demo)
    values (v_v1, 3, 1, 5, false), (v_v2, 50, 0, 5, false), (v_v3, 0, 0, 5, true)
    on conflict (variant_id) do update
      set on_hand = excluded.on_hand, reserved = excluded.reserved,
          low_stock_threshold = excluded.low_stock_threshold, is_demo = excluded.is_demo;
  exception when others then
    v_ok_stock := false;
  end;

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_non, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t19_try($q$select public.admin_report_get('revenue', '{"from":"2001-03-01","to":"2001-03-31"}'::jsonb)$q$);
  v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 1 non-staff refused: ' || coalesce(v_err, 'no error') end;

  -- ===== staff WITHOUT analytics.view (skipped when every staff member has it) =====
  if v_nostaff is not null then
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_nostaff, 'aal', 'aal2', 'role', 'authenticated')::text, true);
    v_err := pg_temp.t19_try($q$select public.admin_report_get('low_stock', '{}'::jsonb)$q$);
    v_res := v_res || case when v_err like 'FORBIDDEN%' then 'ok' else 'FAIL 2 staff without analytics.view refused: ' || coalesce(v_err, 'no error') end;
  else
    v_skipped := v_skipped + 1;
  end if;

  -- ===== staff with analytics.view =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- bad values refused
  v_err := pg_temp.t19_try($q$select public.admin_report_get('nonsense', '{"from":"2001-03-01","to":"2001-03-31"}'::jsonb)$q$);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 3 unknown report refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t19_try($q$select public.admin_report_get('revenue', '{}'::jsonb)$q$);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 4 missing dates refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t19_try($q$select public.admin_report_get('revenue', '{"from":"2001-03-31","to":"2001-03-01"}'::jsonb)$q$);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 5 end before start refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t19_try($q$select public.admin_report_get('revenue', '{"from":"1999-01-01","to":"2001-03-31","grouping":"month"}'::jsonb)$q$);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 6 range over two years refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t19_try($q$select public.admin_report_get('revenue', '{"from":"2000-01-01","to":"2001-03-31","grouping":"day"}'::jsonb)$q$);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 7 day grouping over a year refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t19_try($q$select public.admin_report_get('revenue', '{"from":"2001-03-01","to":"2001-03-31","grouping":"hour"}'::jsonb)$q$);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 8 unknown grouping refused: ' || coalesce(v_err, 'no error') end;
  v_err := pg_temp.t19_try($q$select public.admin_report_get('revenue', '{"from":"not a date","to":"2001-03-31"}'::jsonb)$q$);
  v_res := v_res || case when v_err like 'VALIDATION_FAILED%' then 'ok' else 'FAIL 9 text instead of a date refused: ' || coalesce(v_err, 'no error') end;

  -- a long range is fine for a report that is not grouped by day, and low_stock needs no dates
  v_r := pg_temp.t19_rep('products', '2000-01-01', '2001-03-31', 'day', false);
  v_res := v_res || case when jsonb_typeof(v_r) = 'array' then 'ok' else 'FAIL 10 products over 455 days: ' || coalesce(v_r::text, 'null') end;
  v_err := pg_temp.t19_try($q$select public.admin_report_get('low_stock', '{}'::jsonb)$q$);
  v_res := v_res || case when v_err is null then 'ok' else 'FAIL 11 low_stock without dates: ' || v_err end;

  -- ===== revenue and counted orders =====
  v_r := pg_temp.t19_rep('revenue', '2001-03-01', '2001-03-31', 'month', false);
  v_x := v_r -> 0;
  v_res := v_res || case when jsonb_array_length(v_r) = 1 and v_x ->> 'period' = '2001-03-01' and (v_x ->> 'orders')::int = 4
                          and (v_x ->> 'revenue_minor')::bigint = 220000
                         then 'ok' else 'FAIL 12 revenue month (4 counted orders, 220000): ' || left(v_r::text, 300) end;

  if v_ok_refund then
    v_res := v_res || case when (v_x ->> 'refunded_minor')::bigint = 15000 and (v_x ->> 'net_minor')::bigint = 205000
                           then 'ok' else 'FAIL 13 refunded 15000 (the refund of the cancelled order is not counted here), net 205000: ' || left(v_x::text, 300) end;
  else
    v_skipped := v_skipped + 1;
  end if;

  v_r := pg_temp.t19_rep('revenue', '2001-03-01', '2001-03-31', 'day', false);
  v_res := v_res || case when jsonb_array_length(v_r) = 31
                          and (pg_temp.t19_row(v_r, 'period', '2001-03-05') ->> 'orders')::int = 2
                          and (pg_temp.t19_row(v_r, 'period', '2001-03-05') ->> 'revenue_minor')::bigint = 150000
                          and (pg_temp.t19_row(v_r, 'period', '2001-03-06') ->> 'orders')::int = 0
                         then 'ok' else 'FAIL 14 revenue by day (31 rows; 5 March 150000; 6 March has only a cancelled and an unpaid order = 0): ' || left(v_r::text, 200) end;

  v_r := pg_temp.t19_rep('revenue', '2001-03-01', '2001-03-31', 'week', false);
  v_res := v_res || case when jsonb_array_length(v_r) = 5 and v_r -> 0 ->> 'period' = '2001-02-26'
                          and (pg_temp.t19_row(v_r, 'period', '2001-03-05') ->> 'orders')::int = 2
                          and (pg_temp.t19_row(v_r, 'period', '2001-03-19') ->> 'orders')::int = 2
                         then 'ok' else 'FAIL 15 revenue by week (5 weeks starting Monday 26 Feb): ' || left(v_r::text, 300) end;

  v_r := pg_temp.t19_rep('revenue', '2001-03-01', '2001-03-31', 'month', true);
  v_res := v_res || case when (v_r -> 0 ->> 'orders')::int = 5 and (v_r -> 0 ->> 'revenue_minor')::bigint = 290000
                         then 'ok' else 'FAIL 16 demo order included only when chosen (5 orders, 290000): ' || left(v_r::text, 300) end;

  -- ===== orders over time =====
  v_r := pg_temp.t19_rep('orders', '2001-03-01', '2001-03-31', 'month', false);
  v_x := v_r -> 0;
  v_res := v_res || case when (v_x ->> 'orders')::int = 6 and (v_x ->> 'online_orders')::int = 3 and (v_x ->> 'cod_orders')::int = 3
                         then 'ok' else 'FAIL 17 orders month counts ALL placed orders (6 = 3 online + 3 Cash on Delivery): ' || left(v_x::text, 300) end;
  v_r := pg_temp.t19_rep('orders', '2001-03-01', '2001-03-31', 'month', true);
  v_res := v_res || case when (v_r -> 0 ->> 'orders')::int = 7 then 'ok' else 'FAIL 18 orders with demo (7): ' || left(v_r::text, 300) end;

  -- ===== average order value =====
  v_r := pg_temp.t19_rep('aov', '2001-03-01', '2001-03-31', 'month', false);
  v_x := v_r -> 0;
  v_res := v_res || case when (v_x ->> 'orders')::int = 4 and (v_x ->> 'revenue_minor')::bigint = 220000 and (v_x ->> 'aov_minor')::bigint = 55000
                         then 'ok' else 'FAIL 19 aov (4 orders, 220000, 55000): ' || left(v_x::text, 300) end;
  v_r := pg_temp.t19_rep('aov', '2001-04-01', '2001-04-05', 'day', false);
  v_res := v_res || case when jsonb_array_length(v_r) = 5 and (v_r -> 0 ->> 'aov_minor')::bigint = 0 and (v_r -> 0 ->> 'orders')::int = 0
                         then 'ok' else 'FAIL 20 aov of an empty day is 0, not a division error: ' || left(v_r::text, 300) end;

  -- ===== best-selling products and categories =====
  v_r := pg_temp.t19_rep('products', '2001-03-01', '2001-03-31', 'day', false);
  v_res := v_res || case when v_r -> 0 ->> 'product_name' = 'ZZT19 Shirt' and (v_r -> 0 ->> 'units')::int = 3 and (v_r -> 0 ->> 'revenue_minor')::bigint = 115000
                          and v_r -> 1 ->> 'product_name' = 'ZZT19 Jeans' and (v_r -> 1 ->> 'units')::int = 3 and (v_r -> 1 ->> 'revenue_minor')::bigint = 110000
                         then 'ok' else 'FAIL 21 products (Shirt 3 / 115000 first, Jeans 3 / 110000): ' || left(v_r::text, 300) end;
  v_r := pg_temp.t19_rep('products', '2001-03-01', '2001-03-31', 'day', true);
  v_res := v_res || case when (pg_temp.t19_row(v_r, 'product_name', 'ZZT19 Shirt') ->> 'units')::int = 4
                          and (pg_temp.t19_row(v_r, 'product_name', 'ZZT19 Shirt') ->> 'revenue_minor')::bigint = 185000
                         then 'ok' else 'FAIL 22 products with demo (Shirt 4 / 185000): ' || left(v_r::text, 300) end;
  v_r := pg_temp.t19_rep('categories', '2001-03-01', '2001-03-31', 'day', false);
  v_res := v_res || case when v_r -> 0 ->> 'category_name' = 'ZZT19 Cat One' and (v_r -> 0 ->> 'units')::int = 6 and (v_r -> 0 ->> 'revenue_minor')::bigint = 225000
                          and v_r -> 1 ->> 'category_name' = 'ZZT19 Cat Two' and (v_r -> 1 ->> 'units')::int = 3 and (v_r -> 1 ->> 'revenue_minor')::bigint = 110000
                         then 'ok' else 'FAIL 23 categories (Cat One 6 / 225000, Cat Two 3 / 110000): ' || left(v_r::text, 300) end;

  -- ===== low stock (the situation right now, no dates) =====
  if v_ok_stock then
    v_r := pg_temp.t19_rep('low_stock', null, null, 'day', false);
    v_x := pg_temp.t19_row(v_r, 'sku', 'ZZT19-LOW');
    v_res := v_res || case when v_x is not null and (v_x ->> 'available')::int = 2 and (v_x ->> 'low_stock_level')::int = 5
                            and pg_temp.t19_row(v_r, 'sku', 'ZZT19-OK') is null and pg_temp.t19_row(v_r, 'sku', 'ZZT19-DEMO') is null
                           then 'ok' else 'FAIL 24 low stock (LOW listed with 2 of 5; OK and the demo variant not listed): ' || left(v_r::text, 300) end;
    v_r := pg_temp.t19_rep('low_stock', null, null, 'day', true);
    v_res := v_res || case when pg_temp.t19_row(v_r, 'sku', 'ZZT19-DEMO') is not null then 'ok' else 'FAIL 25 demo variant listed when chosen' end;
  else
    v_skipped := v_skipped + 2;
  end if;

  -- ===== customer acquisition (shape only) =====
  v_r := pg_temp.t19_rep('acquisition', '2001-03-01', '2001-03-31', 'day', false);
  v_res := v_res || case when jsonb_array_length(v_r) = 31 and (select coalesce(sum((e ->> 'new_customers')::int), 0) from jsonb_array_elements(v_r) e) = 0
                         then 'ok' else 'FAIL 26 acquisition (31 day rows, no accounts in 2001): ' || left(v_r::text, 200) end;

  -- ===== returning customers =====
  v_r := pg_temp.t19_rep('returning', '2001-03-01', '2001-03-31', 'day', false);
  v_x := pg_temp.t19_row(v_r, 'period', '2001-03-20');
  v_res := v_res || case when (v_x ->> 'customers')::int = 2 and (v_x ->> 'returning_customers')::int = 1 and (v_x ->> 'returning_percent')::numeric = 50.0
                         then 'ok' else 'FAIL 27 returning on 20 March (2 customers, 1 returning, 50.0): ' || left(coalesce(v_x::text, 'null'), 300) end;
  v_r := pg_temp.t19_rep('returning', '2001-03-01', '2001-03-31', 'month', false);
  v_res := v_res || case when (v_r -> 0 ->> 'customers')::int = 3 and (v_r -> 0 ->> 'returning_customers')::int = 0
                         then 'ok' else 'FAIL 28 returning by month (3 customers, 0 returning: nobody ordered before 1 March): ' || left(v_r::text, 300) end;

  -- ===== coupons =====
  if v_ok_coupon then
    v_r := pg_temp.t19_rep('coupons', '2001-03-01', '2001-03-31', 'day', false);
    v_res := v_res || case when v_r -> 0 ->> 'code' = 'ZZT19CODE' and (v_r -> 0 ->> 'uses')::int = 1 and (v_r -> 0 ->> 'discount_minor')::bigint = 5000
                           then 'ok' else 'FAIL 29 coupons (ZZT19CODE, 1 order, 5000): ' || left(v_r::text, 300) end;
  else
    v_skipped := v_skipped + 1;
  end if;

  -- ===== cancellations and returns =====
  v_r := pg_temp.t19_rep('cancellations', '2001-03-01', '2001-03-31', 'day', false);
  v_res := v_res || case when (pg_temp.t19_row(v_r, 'period', '2001-03-07') ->> 'cancelled_orders')::int = 1
                          and (pg_temp.t19_row(v_r, 'period', '2001-03-06') ->> 'cancelled_orders')::int = 0
                         then 'ok' else 'FAIL 30 cancelled on the day of cancellation (7 March), not the day placed: ' || left(v_r::text, 200) end;
  if v_ok_return then
    v_res := v_res || case when (pg_temp.t19_row(v_r, 'period', '2001-03-06') ->> 'return_requests')::int = 1
                           then 'ok' else 'FAIL 31 return request on 6 March: ' || left(v_r::text, 200) end;
  else
    v_skipped := v_skipped + 1;
  end if;

  -- ===== refunds =====
  if v_ok_refund then
    v_r := pg_temp.t19_rep('refunds', '2001-03-01', '2001-03-31', 'month', false);
    v_res := v_res || case when (v_r -> 0 ->> 'refund_count')::int = 2 and (v_r -> 0 ->> 'refunded_minor')::bigint = 35000
                           then 'ok' else 'FAIL 32 refunds (2 processed refunds, 35000; the pending one is not counted): ' || left(v_r::text, 300) end;
  else
    v_skipped := v_skipped + 1;
  end if;

  -- ===== payment failures =====
  if v_ok_pay then
    v_r := pg_temp.t19_rep('payment_failures', '2001-03-01', '2001-03-31', 'month', false);
    v_res := v_res || case when (v_r -> 0 ->> 'failed_count')::int = 1 and (v_r -> 0 ->> 'failed_minor')::bigint = 20000
                           then 'ok' else 'FAIL 33 payment failures (1 failed, 20000): ' || left(v_r::text, 300) end;
  else
    v_skipped := v_skipped + 1;
  end if;

  select string_agg(r, '; ') into v_fail from unnest(v_res) as r where r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED%(this error is on purpose: it undoes the test data)', cardinality(v_res),
    case when v_skipped > 0 then format(' (%s checks SKIPPED because a test row could not be inserted or every staff member has analytics.view) ', v_skipped) else ' ' end;
end;
$t19$;

-- END OF FILE
