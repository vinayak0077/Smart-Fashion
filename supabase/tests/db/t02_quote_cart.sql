-- Smart Fashion | Phase 1 step 6 | t02_quote_cart.sql (PLAN P1-D file 009)
-- Checks quote_cart (and the order totals made from it) against the rules in CONTRACTS 6c/6d and DECISIONS_LOG P1-19 to P1-27:
--   sale window edges, price override, stock issues, line merging, shipping edges, COD charge, tax rounding and split,
--   coupon rules and limits, discount sharing across lines, and "line totals add up to the order total".
-- Run in the Supabase SQL Editor of the DEVELOPMENT project only. It builds its own test rows (all names start with T02 / t02,
-- PIN codes 999991 to 999994), and ends with a red error on purpose, which undoes every row.
-- EXPECT a red error that starts with "ALL <n> CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
-- NOT RUN by the author (no database in the author's workspace): it counts as "written", not "passed", until you run it.

-- small helpers (temporary: they disappear when your SQL Editor session ends)
create or replace function pg_temp.t02_ok(p_cond boolean, p_label text, p_got text default null)
returns void language plpgsql as $f$
begin
  if p_cond is not true then
    raise exception 'FAILED: % (got: %)', p_label, coalesce(p_got, 'n/a');
  end if;
  perform set_config('t02.n', (coalesce(nullif(current_setting('t02.n', true), ''), '0')::int + 1)::text, true);
end $f$;

create or replace function pg_temp.t02_it(p_variant uuid, p_qty integer)
returns jsonb language sql as $f$
  select jsonb_build_array(jsonb_build_object('variant_id', p_variant, 'quantity', p_qty));
$f$;

create or replace function pg_temp.t02_line(p_quote jsonb, p_variant uuid)
returns jsonb language sql as $f$
  select e from jsonb_array_elements(p_quote -> 'lines') e where e ->> 'variant_id' = p_variant::text limit 1;
$f$;

-- tax inside a tax-inclusive price, rounded half up (the same rule as quote_cart)
create or replace function pg_temp.t02_tax(p_paid bigint, p_rate integer)
returns bigint language sql as $f$
  select round((p_paid * p_rate)::numeric / (10000 + p_rate))::bigint;
$f$;

-- returns 'ok' when every sum inside a quote is consistent, else says what is wrong
create or replace function pg_temp.t02_identity(q jsonb)
returns text language sql as $f$
  select case
    when (q ->> 'total_minor')::bigint <> (q ->> 'subtotal_minor')::bigint - (q ->> 'discount_total_minor')::bigint
         + (q #>> '{shipping,charge_minor}')::bigint + (q ->> 'cod_charge_minor')::bigint
      then 'total <> subtotal - discount + shipping + cod'
    when (select coalesce(sum((e ->> 'line_subtotal_minor')::bigint), 0) from jsonb_array_elements(q -> 'lines') e)
         <> (q ->> 'subtotal_minor')::bigint
      then 'line subtotals do not add up to the subtotal'
    when (select coalesce(sum((e ->> 'line_discount_minor')::bigint), 0) from jsonb_array_elements(q -> 'lines') e)
         <> (q ->> 'discount_total_minor')::bigint
      then 'line discounts do not add up to the discount total'
    when exists (select 1 from jsonb_array_elements(q -> 'lines') e
                 where (e ->> 'line_discount_minor')::bigint > (e ->> 'line_subtotal_minor')::bigint)
      then 'a line discount is bigger than its line'
    when (select coalesce(sum((e ->> 'tax_minor')::bigint), 0) from jsonb_array_elements(q -> 'lines') e)
         <> (q #>> '{tax,total_minor}')::bigint
      then 'line tax does not add up to the tax total'
    when (select coalesce(sum((e ->> 'tax_minor')::bigint), 0) from jsonb_array_elements(q #> '{tax,breakup}') e)
         <> (q #>> '{tax,total_minor}')::bigint
      then 'tax breakup does not add up to the tax total'
    else 'ok'
  end;
$f$;

-- runs one SQL statement and returns its error text ('no error' if it worked)
create or replace function pg_temp.t02_err(p_sql text)
returns text language plpgsql as $f$
begin
  execute p_sql;
  return 'no error';
exception when others then
  return sqlerrm;
end $f$;

do $t02$
declare
  q        jsonb;
  q2       jsonb;
  l        jsonb;
  e        text;
  o1       jsonb;
  o2       jsonb;
  v_n      integer;
  v_skip   integer := 0;
  v_prof   uuid;
  v_has_prof boolean;
  v_tc     uuid;
  v_z1     uuid;
  v_z2     uuid;
  v_ptee   uuid;
  v_psock  uuid;
  v_ctee   uuid;
  v_csock  uuid;
  v_vm     uuid;  -- tee M: normal stock, used for sale tests
  v_vn     uuid;  -- tee N: used for price override tests
  v_vl     uuid;  -- tee L: no stock
  v_vs     uuid;  -- tee S: 3 on hand, 1 reserved => 2 available
  v_vx     uuid;  -- tee XL: switched off
  v_vp     uuid;  -- socks: 33333 each, no sale
  v_addr   jsonb := jsonb_build_object('full_name', 'T02 Buyer', 'phone', '9876543210', 'line1', '1 Test Road',
                                       'city', 'Testville', 'state', 'T02 State', 'pincode', '999991');
  v_cust   jsonb := jsonb_build_object('name', 'T02 Buyer', 'email', 't02.buyer@example.com', 'phone', '9876543210');
  v_sum    bigint;
  v_orow   record;
begin
  -- =====================================================================
  -- SETUP: own test rows (rolled back at the end)
  -- =====================================================================
  insert into public.tax_classes (code, name, hsn_code, rate_bp, price_threshold_minor, rate_above_threshold_bp, is_demo)
  values ('t02_gst', 'T02 test GST', '6109', 500, 100000, 1200, true) returning id into v_tc;

  insert into public.products (slug, name, status, base_price_minor, tax_class_id, is_demo)
  values ('t02-tee', 'T02 Tee', 'published', 99900, v_tc, true) returning id into v_ptee;
  insert into public.products (slug, name, status, base_price_minor, tax_class_id, is_demo)
  values ('t02-socks', 'T02 Socks', 'published', 33333, v_tc, true) returning id into v_psock;

  insert into public.product_colors (product_id, slug, name, is_demo) values (v_ptee, 'black', 'Black', true) returning id into v_ctee;
  insert into public.product_colors (product_id, slug, name, is_demo) values (v_psock, 'white', 'White', true) returning id into v_csock;

  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_ptee, v_ctee, 'T02-TEE-M', 'M', true) returning id into v_vm;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_ptee, v_ctee, 'T02-TEE-N', 'N', true) returning id into v_vn;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_ptee, v_ctee, 'T02-TEE-L', 'L', true) returning id into v_vl;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_ptee, v_ctee, 'T02-TEE-S', 'S', true) returning id into v_vs;
  insert into public.product_variants (product_id, color_id, sku, size, is_active, is_demo) values (v_ptee, v_ctee, 'T02-TEE-XL', 'XL', false, true) returning id into v_vx;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_psock, v_csock, 'T02-SOCK-1', 'Free', true) returning id into v_vp;

  insert into public.inventory (variant_id, on_hand, reserved, is_demo) values
    (v_vm, 20, 0, true), (v_vn, 20, 0, true), (v_vl, 0, 0, true), (v_vs, 3, 1, true), (v_vx, 5, 0, true), (v_vp, 50, 0, true);

  insert into public.shipping_zones (name, is_demo) values ('T02 zone', true) returning id into v_z1;
  insert into public.shipping_zones (name, is_demo) values ('T02 empty zone', true) returning id into v_z2;
  insert into public.shipping_rates (zone_id, method, name, charge_minor, free_above_minor, estimated_min_days, estimated_max_days, is_demo) values
    (v_z1, 'standard', 'T02 standard', 9900, 150000, 3, 5, true),
    (v_z1, 'express',  'T02 express', 19900, null, 1, 2, true);
  insert into public.serviceable_pincodes (pincode, zone_id, city, state, cod_available, is_demo) values
    ('999991', v_z1, 'Testville', 'T02 State', true, true),
    ('999992', v_z1, 'Nocodtown', 'T02 State', false, true),
    ('999994', v_z2, 'Emptyville', 'T02 State', true, true);

  insert into public.settings_public (key, value) values ('seller_state', to_jsonb('T02 State'::text))
    on conflict (key) do update set value = excluded.value;
  insert into public.settings_public (key, value) values ('cod_charge_minor', to_jsonb(5000))
    on conflict (key) do update set value = excluded.value;

  -- =====================================================================
  -- A. BASELINE: one plain line, everything configured
  -- =====================================================================
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991');
  l := pg_temp.t02_line(q, v_vp);
  perform pg_temp.t02_ok((l ->> 'unit_price_minor')::bigint = 33333, 'A1 unit price is the base price', l::text);
  perform pg_temp.t02_ok(jsonb_array_length(l -> 'issues') = 0, 'A2 a good line has no issues', l::text);
  perform pg_temp.t02_ok((q ->> 'subtotal_minor')::bigint = 33333, 'A3 subtotal', q::text);
  perform pg_temp.t02_ok((q #>> '{shipping,charge_minor}')::bigint = 9900 and (q #>> '{shipping,serviceable}')::boolean, 'A4 standard shipping 9900 and serviceable', q::text);
  perform pg_temp.t02_ok((q ->> 'total_minor')::bigint = 43233, 'A5 total = 33333 + 9900', q::text);
  perform pg_temp.t02_ok(jsonb_array_length(q -> 'setup_issues') = 0, 'A6 no setup issues', q::text);
  perform pg_temp.t02_ok(jsonb_typeof(q -> 'coupon') = 'null', 'A7 no coupon sent => coupon is null', q::text);
  perform pg_temp.t02_ok(q ->> 'place_of_supply' = 'T02 State', 'A8 place of supply from the PIN code', q::text);
  perform pg_temp.t02_ok(pg_temp.t02_identity(q) = 'ok', 'A9 sums are consistent', pg_temp.t02_identity(q));

  -- the browser can never set a price: an extra "price" key is ignored
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_vp, 'quantity', 1, 'price', 1, 'unit_price_minor', 1)), null, '999991');
  perform pg_temp.t02_ok((pg_temp.t02_line(q, v_vp) ->> 'unit_price_minor')::bigint = 33333, 'A10 a price sent by the browser is ignored', q::text);

  -- same variant twice => one line, quantities added
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_vp, 'quantity', 1), jsonb_build_object('variant_id', v_vp, 'quantity', 2)), null, '999991');
  perform pg_temp.t02_ok(jsonb_array_length(q -> 'lines') = 1 and (q -> 'lines' -> 0 ->> 'quantity')::int = 3, 'A11 a repeated variant is merged into one line of 3', q::text);

  -- =====================================================================
  -- B. SALE WINDOW EDGES (now() is the same moment all through this test)
  -- =====================================================================
  update public.products set sale_price_minor = 79900, sale_start = now() - interval '1 day', sale_end = now() + interval '1 day' where id = v_ptee;
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vm, 1), null, '999991'), v_vm);
  perform pg_temp.t02_ok((l ->> 'unit_price_minor')::bigint = 79900 and (l ->> 'compare_at_minor')::bigint = 99900, 'B1 inside the sale window: sale price, base price shown as compare-at', l::text);

  update public.products set sale_start = now(), sale_end = now() + interval '1 day' where id = v_ptee;
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vm, 1), null, '999991'), v_vm);
  perform pg_temp.t02_ok((l ->> 'unit_price_minor')::bigint = 79900, 'B2 sale_start equal to now is already on sale (start is inclusive)', l::text);

  update public.products set sale_start = now() - interval '1 day', sale_end = now() where id = v_ptee;
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vm, 1), null, '999991'), v_vm);
  perform pg_temp.t02_ok((l ->> 'unit_price_minor')::bigint = 99900 and l -> 'compare_at_minor' = 'null'::jsonb, 'B3 sale_end equal to now is over (end is exclusive): base price, no compare-at', l::text);

  update public.products set sale_start = now() + interval '1 second', sale_end = now() + interval '1 day' where id = v_ptee;
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vm, 1), null, '999991'), v_vm);
  perform pg_temp.t02_ok((l ->> 'unit_price_minor')::bigint = 99900, 'B4 sale starting one second from now: base price', l::text);

  -- back to a running sale for the next checks
  update public.products set sale_start = now() - interval '1 day', sale_end = now() + interval '1 day' where id = v_ptee;

  -- price override IS the price: no sale on top, no compare-at
  update public.product_variants set price_override_minor = 50000 where id = v_vn;
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vn, 1), null, '999991'), v_vn);
  perform pg_temp.t02_ok((l ->> 'unit_price_minor')::bigint = 50000 and l -> 'compare_at_minor' = 'null'::jsonb, 'B5 a variant price override beats a running sale', l::text);

  -- =====================================================================
  -- C. TAX: threshold edge, rounding, CGST/SGST/IGST split
  -- =====================================================================
  update public.product_variants set price_override_minor = 100000 where id = v_vn;
  q := public.quote_cart(pg_temp.t02_it(v_vn, 1), null, '999991');
  perform pg_temp.t02_ok((q #>> '{tax,breakup,0,rate_bp}')::int = 500, 'C1 a price exactly at the threshold still uses the lower rate (5%)', q::text);
  perform pg_temp.t02_ok((q #>> '{tax,total_minor}')::bigint = pg_temp.t02_tax(100000, 500), 'C2 tax at the lower rate', q::text);

  update public.product_variants set price_override_minor = 100001 where id = v_vn;
  q := public.quote_cart(pg_temp.t02_it(v_vn, 1), null, '999991');
  perform pg_temp.t02_ok((q #>> '{tax,breakup,0,rate_bp}')::int = 1200, 'C3 one paisa above the threshold uses the higher rate (12%)', q::text);
  perform pg_temp.t02_ok((q #>> '{tax,total_minor}')::bigint = pg_temp.t02_tax(100001, 1200), 'C4 tax at the higher rate', q::text);
  perform pg_temp.t02_ok(pg_temp.t02_identity(q) = 'ok', 'C5 sums are consistent', pg_temp.t02_identity(q));

  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), null, '999991');
  perform pg_temp.t02_ok((q #>> '{tax,total_minor}')::bigint = pg_temp.t02_tax(99999, 500), 'C6 tax on 3 x 33333 is rounded half up', q::text);

  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991');
  perform pg_temp.t02_ok(
    (q #>> '{tax,breakup,0,cgst_minor}')::bigint + (q #>> '{tax,breakup,0,sgst_minor}')::bigint = (q #>> '{tax,total_minor}')::bigint
    and (q #> '{tax,breakup,0,igst_minor}') = 'null'::jsonb,
    'C7 same state: CGST + SGST add up to the tax, IGST empty', q::text);

  update public.settings_public set value = to_jsonb('Some Other State'::text) where key = 'seller_state';
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991');
  perform pg_temp.t02_ok(
    (q #>> '{tax,breakup,0,igst_minor}')::bigint = (q #>> '{tax,total_minor}')::bigint and (q #> '{tax,breakup,0,cgst_minor}') = 'null'::jsonb,
    'C8 other state: IGST equals the tax, CGST and SGST empty', q::text);

  delete from public.settings_public where key = 'seller_state';
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991');
  perform pg_temp.t02_ok((q -> 'setup_issues') @> '"seller_state_not_set"'::jsonb, 'C9 no seller_state setting => setup issue seller_state_not_set', q::text);
  insert into public.settings_public (key, value) values ('seller_state', to_jsonb('T02 State'::text));

  -- =====================================================================
  -- D. SHIPPING AND COD
  -- =====================================================================
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, null);
  perform pg_temp.t02_ok(q #>> '{shipping,reason}' = 'pincode_required' and not (q #>> '{shipping,serviceable}')::boolean and (q #>> '{shipping,charge_minor}')::bigint = 0, 'D1 no PIN code => pincode_required, serviceable false, charge 0', q::text);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '12345');
  perform pg_temp.t02_ok(q #>> '{shipping,reason}' = 'invalid_pincode', 'D2 a 5-digit PIN code => invalid_pincode', q::text);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999999');
  perform pg_temp.t02_ok(q #>> '{shipping,reason}' = 'not_serviceable' and not (q #>> '{shipping,serviceable}')::boolean, 'D3 unknown PIN code => not_serviceable', q::text);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999994');
  perform pg_temp.t02_ok(q #>> '{shipping,reason}' = 'not_configured' and (q -> 'setup_issues') @> '"shipping_not_configured"'::jsonb, 'D4 zone without rates => not_configured + setup issue', q::text);

  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991', 'express');
  perform pg_temp.t02_ok((q #>> '{shipping,charge_minor}')::bigint = 19900 and (q #>> '{shipping,estimated_min_days}')::int = 1 and (q #>> '{shipping,estimated_max_days}')::int = 2, 'D5 express: 19900 and 1-2 days', q::text);

  -- free shipping edge on the standard rate (free from 150000 and above)
  update public.product_variants set price_override_minor = 150000 where id = v_vn;
  q := public.quote_cart(pg_temp.t02_it(v_vn, 1), null, '999991');
  perform pg_temp.t02_ok((q #>> '{shipping,charge_minor}')::bigint = 0, 'D6 goods exactly at the free-shipping threshold => shipping 0', q::text);
  update public.product_variants set price_override_minor = 149999 where id = v_vn;
  q := public.quote_cart(pg_temp.t02_it(v_vn, 1), null, '999991');
  perform pg_temp.t02_ok((q #>> '{shipping,charge_minor}')::bigint = 9900, 'D7 one paisa below the threshold => shipping 9900', q::text);
  update public.product_variants set price_override_minor = 150000 where id = v_vn;
  q := public.quote_cart(pg_temp.t02_it(v_vn, 1), null, '999991', 'express');
  perform pg_temp.t02_ok((q #>> '{shipping,charge_minor}')::bigint = 19900, 'D8 express has no free threshold', q::text);
  update public.product_variants set price_override_minor = null where id = v_vn;

  -- cash on delivery
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991', 'standard', 'cod');
  perform pg_temp.t02_ok((q ->> 'cod_charge_minor')::bigint = 5000 and (q ->> 'total_minor')::bigint = 33333 + 9900 + 5000, 'D9 COD adds the COD charge: 33333 + 9900 + 5000', q::text);
  perform pg_temp.t02_ok(pg_temp.t02_identity(q) = 'ok', 'D10 sums are consistent for COD', pg_temp.t02_identity(q));
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999992', 'standard', 'cod');
  perform pg_temp.t02_ok(q #>> '{shipping,reason}' = 'cod_not_available' and not (q #>> '{shipping,serviceable}')::boolean and (q #>> '{shipping,charge_minor}')::bigint = 0, 'D11 PIN without COD => cod_not_available, serviceable false, charge 0', q::text);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999992', 'standard', 'online');
  perform pg_temp.t02_ok((q #>> '{shipping,serviceable}')::boolean and (q ->> 'cod_charge_minor')::bigint = 0, 'D12 the same PIN works for online payment with no COD charge', q::text);
  delete from public.settings_public where key = 'cod_charge_minor';
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991', 'standard', 'cod');
  perform pg_temp.t02_ok((q -> 'setup_issues') @> '"cod_charge_not_set"'::jsonb and (q ->> 'cod_charge_minor')::bigint = 0, 'D13 COD without a cod_charge_minor setting => setup issue cod_charge_not_set', q::text);
  insert into public.settings_public (key, value) values ('cod_charge_minor', to_jsonb(5000));

  -- =====================================================================
  -- E. STOCK ISSUES AND UNAVAILABLE LINES
  -- =====================================================================
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vl, 1), null, '999991'), v_vl);
  perform pg_temp.t02_ok((l -> 'issues') @> '"out_of_stock"'::jsonb and l ->> 'product_name' = 'T02 Tee' and (l ->> 'line_subtotal_minor')::bigint > 0, 'E1 zero stock => out_of_stock, still named and priced', l::text);

  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vs, 3), null, '999991'), v_vs);
  perform pg_temp.t02_ok((l -> 'issues') @> '"insufficient_stock"'::jsonb and (l ->> 'available_quantity')::int = 2, 'E2 asking for 3 when 2 are free (3 on hand, 1 reserved) => insufficient_stock, available 2', l::text);
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vs, 2), null, '999991'), v_vs);
  perform pg_temp.t02_ok(jsonb_array_length(l -> 'issues') = 0, 'E3 asking for exactly the free amount (2) is fine', l::text);

  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_vs, 'quantity', 1), jsonb_build_object('variant_id', v_vs, 'quantity', 2)), null, '999991');
  perform pg_temp.t02_ok(jsonb_array_length(q -> 'lines') = 1 and (pg_temp.t02_line(q, v_vs) -> 'issues') @> '"insufficient_stock"'::jsonb, 'E4 two lines of the same variant are checked together (1 + 2 > 2)', q::text);

  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_vx, 'quantity', 1), jsonb_build_object('variant_id', v_vp, 'quantity', 1)), null, '999991');
  l := pg_temp.t02_line(q, v_vx);
  perform pg_temp.t02_ok((l -> 'issues') @> '"unavailable"'::jsonb and l ->> 'product_name' = '' and (l ->> 'line_subtotal_minor')::bigint = 0, 'E5 a switched-off variant => unavailable, no name, costs nothing', q::text);
  perform pg_temp.t02_ok((q ->> 'subtotal_minor')::bigint = 33333, 'E6 the unavailable line is not in the subtotal', q::text);

  q := public.quote_cart(pg_temp.t02_it(gen_random_uuid(), 1), null, '999991');
  perform pg_temp.t02_ok((q -> 'lines' -> 0 -> 'issues') @> '"unavailable"'::jsonb, 'E7 a variant that does not exist => unavailable', q::text);

  update public.products set status = 'draft' where id = v_psock;
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991'), v_vp);
  perform pg_temp.t02_ok((l -> 'issues') @> '"unavailable"'::jsonb, 'E8 a draft product => unavailable', l::text);
  update public.products set status = 'published', publish_at = now() + interval '1 hour' where id = v_psock;
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991'), v_vp);
  perform pg_temp.t02_ok((l -> 'issues') @> '"unavailable"'::jsonb, 'E9 publish_at in the future => unavailable', l::text);
  update public.products set publish_at = now() where id = v_psock;
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991'), v_vp);
  perform pg_temp.t02_ok(jsonb_array_length(l -> 'issues') = 0, 'E10 publish_at equal to now => available', l::text);
  update public.products set publish_at = null, deleted_at = now() where id = v_psock;
  l := pg_temp.t02_line(public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991'), v_vp);
  perform pg_temp.t02_ok((l -> 'issues') @> '"unavailable"'::jsonb, 'E11 a deleted product => unavailable', l::text);
  update public.products set deleted_at = null where id = v_psock;

  -- bad input is refused with VALIDATION_FAILED
  e := pg_temp.t02_err(format($f$select public.quote_cart(%L::jsonb, null, '999991', 'drone')$f$, pg_temp.t02_it(v_vp, 1)::text));
  perform pg_temp.t02_ok(e like 'VALIDATION_FAILED%', 'E12 unknown shipping method is refused', e);
  e := pg_temp.t02_err(format($f$select public.quote_cart(%L::jsonb, null, '999991', 'standard', 'barter')$f$, pg_temp.t02_it(v_vp, 1)::text));
  perform pg_temp.t02_ok(e like 'VALIDATION_FAILED%', 'E13 unknown payment method is refused', e);
  e := pg_temp.t02_err(format($f$select public.quote_cart(%L::jsonb, null, '999991')$f$, pg_temp.t02_it(v_vp, 0)::text));
  perform pg_temp.t02_ok(e like 'VALIDATION_FAILED%', 'E14 quantity 0 is refused', e);
  e := pg_temp.t02_err(format($f$select public.quote_cart(%L::jsonb, null, '999991')$f$, pg_temp.t02_it(v_vp, 101)::text));
  perform pg_temp.t02_ok(e like 'VALIDATION_FAILED%', 'E15 quantity 101 is refused', e);
  e := pg_temp.t02_err(format($f$select public.quote_cart(%L::jsonb, null, '999991')$f$,
        (select jsonb_agg(jsonb_build_object('variant_id', gen_random_uuid(), 'quantity', 1)) from generate_series(1, 51))::text));
  perform pg_temp.t02_ok(e like 'VALIDATION_FAILED%', 'E16 51 cart lines are refused (limit 50)', e);
  e := pg_temp.t02_err($f$select public.quote_cart('{"variant_id": "x"}'::jsonb, null, '999991')$f$);
  perform pg_temp.t02_ok(e like 'VALIDATION_FAILED%', 'E17 items that are not a list are refused', e);
  e := pg_temp.t02_err($f$select public.quote_cart('[{"variant_id": "not-a-uuid", "quantity": 1}]'::jsonb, null, '999991')$f$);
  perform pg_temp.t02_ok(e like 'VALIDATION_FAILED%', 'E18 a bad variant id is refused', e);

  -- =====================================================================
  -- F. COUPONS: kinds, rounding, caps, dates, limits
  -- =====================================================================
  insert into public.coupons (code, discount_type, discount_value, is_demo) values ('T02PCT', 'percent', 1000, true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), 'T02PCT', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,valid}')::boolean and (q #>> '{coupon,discount_minor}')::bigint = 9999, 'F1 10% of 99999 = 9999.9 is rounded DOWN to 9999', q::text);
  perform pg_temp.t02_ok((q ->> 'total_minor')::bigint = 99999 - 9999 + 9900, 'F2 total = 99999 - 9999 + 9900', q::text);
  perform pg_temp.t02_ok(pg_temp.t02_identity(q) = 'ok', 'F3 sums are consistent with a coupon', pg_temp.t02_identity(q));
  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), 't02pct', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,valid}')::boolean and q #>> '{coupon,code}' = 'T02PCT', 'F4 the code is found whatever the letter case', q::text);

  insert into public.coupons (code, discount_type, discount_value, max_discount_minor, is_demo) values ('T02CAP', 'percent', 5000, 3000, true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), 'T02CAP', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,discount_minor}')::bigint = 3000, 'F5 a 50% coupon is capped by max_discount_minor (3000)', q::text);

  insert into public.coupons (code, discount_type, discount_value, is_demo) values ('T02FIX', 'fixed', 500000, true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), 'T02FIX', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,discount_minor}')::bigint = 99999 and (q ->> 'total_minor')::bigint = 0 and (q #>> '{shipping,charge_minor}')::bigint = 0,
    'F6 a fixed coupon bigger than the goods only takes the goods; nothing left to ship => total 0', q::text);

  insert into public.coupons (code, discount_type, discount_value, min_order_minor, is_demo) values ('T02MIN', 'fixed', 1000, 99999, true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), 'T02MIN', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,valid}')::boolean, 'F7 goods exactly equal to the minimum order => coupon works', q::text);
  update public.coupons set min_order_minor = 100000 where code = 'T02MIN';
  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), 'T02MIN', '999991');
  perform pg_temp.t02_ok(not (q #>> '{coupon,valid}')::boolean and q #>> '{coupon,error_code}' = 'COUPON_MIN_ORDER' and (q ->> 'discount_total_minor')::bigint = 0,
    'F8 one paisa under the minimum order => COUPON_MIN_ORDER, no discount', q::text);

  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02NOPE', '999991');
  perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_INVALID', 'F9 unknown code => COUPON_INVALID', q::text);
  insert into public.coupons (code, discount_type, discount_value, is_active, is_demo) values ('T02OFF', 'fixed', 1000, false, true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02OFF', '999991');
  perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_INVALID', 'F10 switched-off coupon => COUPON_INVALID', q::text);
  insert into public.coupons (code, discount_type, discount_value, deleted_at, is_demo) values ('T02GONE', 'fixed', 1000, now(), true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02GONE', '999991');
  perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_INVALID', 'F11 deleted coupon => COUPON_INVALID', q::text);

  insert into public.coupons (code, discount_type, discount_value, starts_at, is_demo) values ('T02LATER', 'fixed', 1000, now() + interval '1 hour', true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02LATER', '999991');
  perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_NOT_STARTED', 'F12 starts in the future => COUPON_NOT_STARTED', q::text);
  insert into public.coupons (code, discount_type, discount_value, starts_at, is_demo) values ('T02STARTNOW', 'fixed', 1000, now(), true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02STARTNOW', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,valid}')::boolean, 'F13 starts_at equal to now => already valid (start is inclusive)', q::text);
  insert into public.coupons (code, discount_type, discount_value, ends_at, is_demo) values ('T02ENDNOW', 'fixed', 1000, now(), true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02ENDNOW', '999991');
  perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_EXPIRED', 'F14 ends_at equal to now => COUPON_EXPIRED (end is exclusive)', q::text);
  insert into public.coupons (code, discount_type, discount_value, ends_at, is_demo) values ('T02ENDSOON', 'fixed', 1000, now() + interval '1 second', true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02ENDSOON', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,valid}')::boolean, 'F15 ends one second from now => still valid', q::text);

  insert into public.coupons (code, discount_type, discount_value, first_order_only, is_demo) values ('T02FIRST', 'fixed', 1000, true, true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02FIRST', '999991');
  perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_NOT_ELIGIBLE', 'F16 first-order-only coupon for a guest => COUPON_NOT_ELIGIBLE', q::text);

  -- coupons that skip discounted items
  insert into public.coupons (code, discount_type, discount_value, excludes_discounted_items, is_demo) values ('T02NOSALE', 'percent', 1000, true, true);
  q := public.quote_cart(pg_temp.t02_it(v_vm, 1), 'T02NOSALE', '999991');
  perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_NOT_ELIGIBLE', 'F17 only a sale item in the cart + "excludes discounted items" => COUPON_NOT_ELIGIBLE', q::text);
  q := public.quote_cart(pg_temp.t02_it(v_vm, 1) || pg_temp.t02_it(v_vp, 1), 'T02NOSALE', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,discount_minor}')::bigint = 3333
    and (pg_temp.t02_line(q, v_vm) ->> 'line_discount_minor')::bigint = 0
    and (pg_temp.t02_line(q, v_vp) ->> 'line_discount_minor')::bigint = 3333,
    'F18 sale line gets no discount; 10% of the full-price line (33333) = 3333', q::text);

  -- the discount is shared across lines in whole paise and always adds up
  insert into public.coupons (code, discount_type, discount_value, is_demo) values ('T02FIX1001', 'fixed', 1001, true);
  q := public.quote_cart(pg_temp.t02_it(v_vm, 1) || pg_temp.t02_it(v_vp, 3), 'T02FIX1001', '999991');
  perform pg_temp.t02_ok((q ->> 'discount_total_minor')::bigint = 1001 and pg_temp.t02_identity(q) = 'ok', 'F19 a discount of 1001 shared over two lines adds up exactly (no lost paisa)', pg_temp.t02_identity(q) || ' ' || q::text);
  q := public.quote_cart(pg_temp.t02_it(v_vm, 1) || pg_temp.t02_it(v_vp, 3), 'T02PCT', '999991');
  perform pg_temp.t02_ok(pg_temp.t02_identity(q) = 'ok', 'F20 a percent coupon over two lines: all sums consistent', pg_temp.t02_identity(q) || ' ' || q::text);

  -- =====================================================================
  -- G. REAL ORDERS: coupon usage limits, totals, stock hold
  -- =====================================================================
  insert into public.coupons (code, discount_type, discount_value, usage_limit_total, is_demo) values ('T02ONCE', 'fixed', 1000, 1, true);
  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), 'T02ONCE', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,valid}')::boolean, 'G1 a coupon with a total limit of 1 works before anyone used it', q::text);

  o1 := public.create_order_tx(gen_random_uuid(), pg_temp.t02_it(v_vp, 3), v_cust, v_addr, null, 'T02ONCE', 'standard', 'online', null, null, null);
  perform pg_temp.t02_ok((o1 ->> 'total_minor')::bigint = (q ->> 'total_minor')::bigint, 'G2 the order total equals the quote total', o1::text || ' vs ' || (q ->> 'total_minor'));

  select * into v_orow from public.orders where id = (o1 ->> 'order_id')::uuid;
  perform pg_temp.t02_ok(v_orow.total_minor = v_orow.subtotal_minor - v_orow.discount_total_minor + v_orow.shipping_charge_minor + v_orow.cod_charge_minor,
    'G3 order: total = subtotal - discount + shipping + COD', row_to_json(v_orow)::text);
  select coalesce(sum(line_subtotal_minor - line_discount_minor), 0) into v_sum from public.order_items where order_id = v_orow.id;
  perform pg_temp.t02_ok(v_sum = v_orow.subtotal_minor - v_orow.discount_total_minor, 'G4 order lines (after discount) add up to subtotal - discount', v_sum::text);
  select coalesce(sum(tax_minor), 0) into v_sum from public.order_items where order_id = v_orow.id;
  perform pg_temp.t02_ok(v_sum = v_orow.tax_total_minor, 'G5 order line tax adds up to the order tax total', v_sum::text);
  select coalesce(sum(line_subtotal_minor), 0) into v_sum from public.order_items where order_id = v_orow.id;
  perform pg_temp.t02_ok(v_sum = v_orow.subtotal_minor, 'G6 order line subtotals add up to the order subtotal', v_sum::text);

  perform pg_temp.t02_ok((select reserved from public.inventory where variant_id = v_vp) = 3, 'G7 the order holds 3 pieces of stock', (select reserved::text from public.inventory where variant_id = v_vp));
  q := public.quote_cart(pg_temp.t02_it(v_vp, 1), null, '999991');
  perform pg_temp.t02_ok((pg_temp.t02_line(q, v_vp) ->> 'available_quantity')::int = 47, 'G8 the quote shows on_hand - reserved (50 - 3 = 47)', q::text);

  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), 'T02ONCE', '999991');
  perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_LIMIT_REACHED', 'G9 after one pending use, a coupon with limit 1 => COUPON_LIMIT_REACHED', q::text);
  update public.coupon_redemptions set status = 'released', released_at = now() where order_id = (o1 ->> 'order_id')::uuid;
  q := public.quote_cart(pg_temp.t02_it(v_vp, 3), 'T02ONCE', '999991');
  perform pg_temp.t02_ok((q #>> '{coupon,valid}')::boolean, 'G10 a released use no longer counts against the limit', q::text);

  -- one use per customer, guests are recognised by e-mail address
  insert into public.coupons (code, discount_type, discount_value, usage_limit_per_user, is_demo) values ('T02PERUSER', 'fixed', 500, 1, true);
  o2 := public.create_order_tx(gen_random_uuid(), pg_temp.t02_it(v_vp, 1), jsonb_build_object('name', 'Same Person', 'email', 't02.same@example.com', 'phone', '9876543210'), v_addr, null, 'T02PERUSER', 'standard', 'online', null, null, null);
  e := pg_temp.t02_err(format($f$select public.create_order_tx(%L::uuid, %L::jsonb, %L::jsonb, %L::jsonb, null, 'T02PERUSER', 'standard', 'online', null, null, null)$f$,
        gen_random_uuid(), pg_temp.t02_it(v_vp, 1)::text,
        jsonb_build_object('name', 'Same Person', 'email', 'T02.SAME@example.com', 'phone', '9876543210')::text, v_addr::text));
  perform pg_temp.t02_ok(e like 'COUPON_ALREADY_USED%', 'G11 the same e-mail (any letter case) cannot use a one-per-customer coupon twice', e);
  e := pg_temp.t02_err(format($f$select public.create_order_tx(%L::uuid, %L::jsonb, %L::jsonb, %L::jsonb, null, 'T02PERUSER', 'standard', 'online', null, null, null)$f$,
        gen_random_uuid(), pg_temp.t02_it(v_vp, 1)::text,
        jsonb_build_object('name', 'Other Person', 'email', 't02.other@example.com', 'phone', '9876543210')::text, v_addr::text));
  perform pg_temp.t02_ok(e = 'no error', 'G12 a different e-mail can still use it', e);

  -- COD order totals
  o2 := public.create_order_tx(gen_random_uuid(), pg_temp.t02_it(v_vp, 1), v_cust, v_addr, null, null, 'standard', 'cod', null, null, null);
  select * into v_orow from public.orders where id = (o2 ->> 'order_id')::uuid;
  perform pg_temp.t02_ok(v_orow.total_minor = 33333 + 9900 + 5000 and v_orow.cod_charge_minor = 5000, 'G13 COD order: total 48233, COD charge 5000', row_to_json(v_orow)::text);
  perform pg_temp.t02_ok(v_orow.total_minor = v_orow.subtotal_minor - v_orow.discount_total_minor + v_orow.shipping_charge_minor + v_orow.cod_charge_minor, 'G14 COD order: total = subtotal - discount + shipping + COD', row_to_json(v_orow)::text);

  -- a wrong expected total is refused and leaves no order behind
  e := pg_temp.t02_err(format($f$select public.create_order_tx(%L::uuid, %L::jsonb, %L::jsonb, %L::jsonb, null, null, 'standard', 'online', null, null, 1)$f$,
        '00000000-0000-4000-8000-0000000000a2', pg_temp.t02_it(v_vp, 1)::text, v_cust::text, v_addr::text));
  perform pg_temp.t02_ok(e like 'PRICE_CHANGED%', 'G15 an expected total that does not match => PRICE_CHANGED', e);
  perform pg_temp.t02_ok(not exists (select 1 from public.orders where idempotency_key = '00000000-0000-4000-8000-0000000000a2'), 'G16 the refused order left nothing behind', null);

  -- signed-in customer checks (need one existing account; skipped on a project with no sign-ups)
  select id into v_prof from public.profiles order by created_at limit 1;
  v_has_prof := found;
  if v_has_prof then
    insert into public.coupons (code, discount_type, discount_value, usage_limit_per_user, is_demo) values ('T02USER1', 'fixed', 700, 1, true);
    perform public.create_order_tx(gen_random_uuid(), pg_temp.t02_it(v_vp, 1), v_cust, v_addr, null, 'T02USER1', 'standard', 'online', v_prof, null, null);
    q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02USER1', '999991', 'standard', 'online', v_prof);
    perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_ALREADY_USED', 'G17 a signed-in customer cannot use a one-per-customer coupon twice', q::text);
    q := public.quote_cart(pg_temp.t02_it(v_vp, 1), 'T02FIRST', '999991', 'standard', 'online', v_prof);
    perform pg_temp.t02_ok(q #>> '{coupon,error_code}' = 'COUPON_NOT_ELIGIBLE', 'G18 first-order-only is refused once the customer has an order', q::text);
  else
    v_skip := 2;
  end if;

  -- =====================================================================
  -- DONE: end on purpose with an error so that every test row is undone
  -- =====================================================================
  v_n := current_setting('t02.n')::int;
  if v_skip > 0 then
    raise exception 'ALL % CHECKS PASSED (% signed-in checks SKIPPED: no customer account exists yet). This red error is on purpose: it undoes the test data.', v_n, v_skip;
  end if;
  raise exception 'ALL % CHECKS PASSED. This red error is on purpose: it undoes the test data.', v_n;
end
$t02$;

-- END OF FILE
