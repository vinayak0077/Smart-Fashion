-- Smart Fashion | Phase 1 step 3 part A | 004 manual smoke check (run by YOU in the Supabase SQL Editor, DEVELOPMENT project only)
--
-- WHAT IT DOES: creates a few clearly named test rows (ZZ smoke ...), runs 29 checks on quote_cart, reserve_stock,
-- release_stock, convert_stock and the coupon rate limit, then STOPS WITH AN ERROR ON PURPOSE so the database rolls
-- back everything. Nothing is saved. Run it as often as you like.
--
-- HOW TO READ THE RESULT: the red message is expected. Look only at its first words:
--   "ALL 29 CHECKS PASSED ..."  = good
--   "FAILED n of 29 ..."        = copy the whole message to Claude
-- Any other error text = copy it to Claude too (it means a function has a bug).
-- This is NOT the full test suite (that is Phase 1 step 6).

do $$
declare
  v_res   jsonb := '[]'::jsonb;
  q       jsonb;
  q2      jsonb;
  v_tax   uuid;  v_pa uuid;  v_pb uuid;  v_ca uuid;  v_cb uuid;
  v_v1    uuid;  v_v2 uuid;  v_v3 uuid;  v_v4 uuid;
  v_zone  uuid;
  v_o1    uuid;  v_o2 uuid;
  v_r     jsonb;
  v_caught text;
  v_n     bigint;
  v_n2    bigint;
  v_first text;
  v_last  text;
  v_fail  integer;
  v_cnt   integer;
  v_msg   text;
  i       integer;
begin
  -- ===== test data (all is_demo = true, all rolled back) ======================
  insert into public.tax_classes (code, name, hsn_code, rate_bp, price_threshold_minor, rate_above_threshold_bp, is_demo)
  values ('zz_smoke_tax', 'ZZ smoke tax', '6203', 500, 100000, 1200, true) returning id into v_tax;

  insert into public.products (slug, name, status, base_price_minor, sale_price_minor, sale_start, sale_end, tax_class_id, is_demo)
  values ('zz-smoke-jeans', 'ZZ Smoke Jeans', 'published', 150000, 120000, now() - interval '1 day', now() + interval '1 day', v_tax, true)
  returning id into v_pa;
  insert into public.products (slug, name, status, base_price_minor, tax_class_id, is_demo)
  values ('zz-smoke-tee', 'ZZ Smoke Tee', 'published', 50000, v_tax, true) returning id into v_pb;

  insert into public.product_colors (product_id, slug, name, is_demo) values (v_pa, 'blue', 'Blue', true) returning id into v_ca;
  insert into public.product_colors (product_id, slug, name, is_demo) values (v_pb, 'white', 'White', true) returning id into v_cb;

  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_pa, v_ca, 'ZZ-SMOKE-1', 'M', true) returning id into v_v1;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_pb, v_cb, 'ZZ-SMOKE-2', 'L', true) returning id into v_v2;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_pa, v_ca, 'ZZ-SMOKE-3', 'S', true) returning id into v_v3;
  insert into public.product_variants (product_id, color_id, sku, size, price_override_minor, is_demo) values (v_pb, v_cb, 'ZZ-SMOKE-4', 'XL', 60000, true) returning id into v_v4;

  insert into public.inventory (variant_id, on_hand, reserved, is_demo) values (v_v1, 10, 0, true), (v_v2, 2, 0, true), (v_v3, 0, 0, true), (v_v4, 5, 0, true);

  insert into public.shipping_zones (name, states, is_demo) values ('ZZ smoke zone', array['Punjab'], true) returning id into v_zone;
  insert into public.shipping_rates (zone_id, method, name, charge_minor, free_above_minor, estimated_min_days, estimated_max_days, is_demo)
  values (v_zone, 'standard', 'Standard', 9900, 300000, 3, 5, true);
  insert into public.serviceable_pincodes (pincode, zone_id, city, state, cod_available, is_demo)
  values ('911111', v_zone, 'Smoketown', 'Punjab', true, true);
  insert into public.settings_public (key, value) values ('cod_charge_minor', '4900'::jsonb), ('seller_state', '"Punjab"'::jsonb)
  on conflict (key) do update set value = excluded.value;

  insert into public.coupons (code, discount_type, discount_value, is_demo) values ('ZZSMOKE10', 'percent', 1000, true);
  insert into public.coupons (code, discount_type, discount_value, is_demo) values ('ZZSMOKE-FIX', 'fixed', 100, true);
  insert into public.coupons (code, discount_type, discount_value, excludes_discounted_items, is_demo) values ('ZZSMOKE-NOSALE', 'percent', 1000, true, true);
  insert into public.coupons (code, discount_type, discount_value, ends_at, is_demo) values ('ZZSMOKE-OLD', 'percent', 1000, now() - interval '1 day', true);

  -- ===== quote_cart ===========================================================
  -- Q1/Q2: sale price is used; a price sent by the browser is ignored
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v1, 'quantity', 2, 'price', 1)));
  v_res := v_res || jsonb_build_object('name', 'Q1 sale price used (120000, was 150000)',
    'ok', coalesce((q #>> '{lines,0,unit_price_minor}')::bigint = 120000 and (q #>> '{lines,0,compare_at_minor}')::bigint = 150000, false), 'detail', left(q::text, 300));
  v_res := v_res || jsonb_build_object('name', 'Q2 browser price ignored, line subtotal 240000',
    'ok', coalesce((q #>> '{lines,0,line_subtotal_minor}')::bigint = 240000 and (q ->> 'subtotal_minor')::bigint = 240000, false), 'detail', left(q::text, 300));

  -- Q3: mixed cart, free shipping, COD: lines + shipping + COD = total
  q := public.quote_cart(jsonb_build_array(
         jsonb_build_object('variant_id', v_v1, 'quantity', 2),
         jsonb_build_object('variant_id', v_v2, 'quantity', 1),
         jsonb_build_object('variant_id', v_v4, 'quantity', 1)), null, '911111', 'standard', 'cod');
  v_res := v_res || jsonb_build_object('name', 'Q3 override price 60000 used for the XL variant',
    'ok', coalesce((q #>> '{lines,2,unit_price_minor}')::bigint = 60000 and (q #>> '{lines,2,compare_at_minor}') is null, false), 'detail', left(q::text, 300));
  v_n := (select coalesce(sum((l ->> 'line_subtotal_minor')::bigint - (l ->> 'line_discount_minor')::bigint), 0) from jsonb_array_elements(q -> 'lines') l);
  v_res := v_res || jsonb_build_object('name', 'Q4 line totals + shipping + COD = total_minor',
    'ok', coalesce(v_n + (q #>> '{shipping,charge_minor}')::bigint + (q ->> 'cod_charge_minor')::bigint = (q ->> 'total_minor')::bigint, false), 'detail', left(q::text, 300));
  v_res := v_res || jsonb_build_object('name', 'Q5 free shipping at 350000 goods, COD charge 4900, total 354900',
    'ok', coalesce((q #>> '{shipping,charge_minor}')::bigint = 0 and (q ->> 'cod_charge_minor')::bigint = 4900 and (q ->> 'total_minor')::bigint = 354900, false), 'detail', left(q::text, 300));

  -- Q6: small cart pays shipping; online has no COD charge
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 1)), null, '911111', 'standard', 'online');
  v_res := v_res || jsonb_build_object('name', 'Q6 shipping 9900 for a small cart, 3-5 days, serviceable, no COD charge, total 59900',
    'ok', coalesce((q #>> '{shipping,charge_minor}')::bigint = 9900 and (q #>> '{shipping,serviceable}')::boolean
                   and (q #>> '{shipping,estimated_min_days}')::integer = 3 and (q #>> '{shipping,estimated_max_days}')::integer = 5
                   and (q ->> 'cod_charge_minor')::bigint = 0 and (q ->> 'total_minor')::bigint = 59900, false), 'detail', left(q::text, 300));

  -- Q7: no PIN code yet
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 1)));
  v_res := v_res || jsonb_build_object('name', 'Q7 no PIN: reason pincode_required, not serviceable, no shipping charge',
    'ok', coalesce((q #>> '{shipping,reason}') = 'pincode_required' and not (q #>> '{shipping,serviceable}')::boolean and (q #>> '{shipping,charge_minor}')::bigint = 0, false), 'detail', left(q::text, 300));

  -- Q8: 10% coupon, split across lines
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v1, 'quantity', 1), jsonb_build_object('variant_id', v_v2, 'quantity', 1)), 'zzsmoke10');
  v_n := (select coalesce(sum((l ->> 'line_discount_minor')::bigint), 0) from jsonb_array_elements(q -> 'lines') l);
  v_res := v_res || jsonb_build_object('name', 'Q8 10% coupon (any letter case): discount 17000 and lines add up to it',
    'ok', coalesce((q #>> '{coupon,valid}')::boolean and (q #>> '{coupon,discount_minor}')::bigint = 17000
                   and (q ->> 'discount_total_minor')::bigint = 17000 and v_n = 17000, false), 'detail', left(q::text, 300));

  -- Q9: rounding: 100 paise over three lines, every paise accounted for
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v1, 'quantity', 1), jsonb_build_object('variant_id', v_v2, 'quantity', 1), jsonb_build_object('variant_id', v_v4, 'quantity', 1)), 'ZZSMOKE-FIX');
  v_n := (select coalesce(sum((l ->> 'line_discount_minor')::bigint), 0) from jsonb_array_elements(q -> 'lines') l);
  v_res := v_res || jsonb_build_object('name', 'Q9 rounding: line discounts add up to exactly 100; leftover paise on the largest line (53)',
    'ok', coalesce(v_n = 100 and (q ->> 'discount_total_minor')::bigint = 100 and (q #>> '{lines,0,line_discount_minor}')::bigint = 53, false), 'detail', left(q::text, 300));

  -- Q10: coupon that skips already-discounted items
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v1, 'quantity', 1), jsonb_build_object('variant_id', v_v2, 'quantity', 1)), 'ZZSMOKE-NOSALE');
  v_res := v_res || jsonb_build_object('name', 'Q10 "exclude discounted" coupon: sale line 0, other line 5000',
    'ok', coalesce((q #>> '{lines,0,line_discount_minor}')::bigint = 0 and (q #>> '{lines,1,line_discount_minor}')::bigint = 5000, false), 'detail', left(q::text, 300));

  -- Q11/Q12: bad coupons
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 1)), 'ZZSMOKE-OLD');
  v_res := v_res || jsonb_build_object('name', 'Q11 expired coupon: COUPON_EXPIRED, not valid, discount 0',
    'ok', coalesce((q #>> '{coupon,error_code}') = 'COUPON_EXPIRED' and not (q #>> '{coupon,valid}')::boolean and (q ->> 'discount_total_minor')::bigint = 0, false), 'detail', left(q::text, 300));
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 1)), 'NOPE-NOPE');
  v_res := v_res || jsonb_build_object('name', 'Q12 unknown coupon: COUPON_INVALID',
    'ok', coalesce((q #>> '{coupon,error_code}') = 'COUPON_INVALID', false), 'detail', left(q::text, 300));

  -- Q13/Q14/Q15: stock issues and unavailable items
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v3, 'quantity', 1)));
  v_res := v_res || jsonb_build_object('name', 'Q13 zero stock: issue out_of_stock',
    'ok', coalesce((q #>> '{lines,0,issues,0}') = 'out_of_stock', false), 'detail', left(q::text, 300));
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 3)));
  v_res := v_res || jsonb_build_object('name', 'Q14 asking for 3 when 2 exist: insufficient_stock, available 2',
    'ok', coalesce((q #>> '{lines,0,issues,0}') = 'insufficient_stock' and (q #>> '{lines,0,available_quantity}')::integer = 2, false), 'detail', left(q::text, 300));
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', gen_random_uuid(), 'quantity', 1)));
  v_res := v_res || jsonb_build_object('name', 'Q15 unknown variant: unavailable, no name, costs nothing',
    'ok', coalesce((q #>> '{lines,0,issues,0}') = 'unavailable' and (q #>> '{lines,0,product_name}') = '' and (q ->> 'subtotal_minor')::bigint = 0, false), 'detail', left(q::text, 300));

  -- Q16/Q17: tax is extracted from the price (prices include tax); 12% above 100000, 5% below
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v1, 'quantity', 1), jsonb_build_object('variant_id', v_v2, 'quantity', 1)), null, '911111');
  v_res := v_res || jsonb_build_object('name', 'Q16 tax: 12857 on the 120000 line, 2381 on the 50000 line',
    'ok', coalesce((q #>> '{lines,0,tax_minor}')::bigint = 12857 and (q #>> '{lines,1,tax_minor}')::bigint = 2381, false), 'detail', left(q::text, 300));
  v_n := (select coalesce(sum((b ->> 'tax_minor')::bigint), 0) from jsonb_array_elements(q #> '{tax,breakup}') b);
  v_res := v_res || jsonb_build_object('name', 'Q17 same-state sale: CGST+SGST shown, breakup adds up to tax total, place of supply Punjab',
    'ok', coalesce((q #>> '{tax,breakup,0,cgst_minor}') is not null and (q #>> '{tax,breakup,0,igst_minor}') is null
                   and v_n = (q #>> '{tax,total_minor}')::bigint and (q ->> 'place_of_supply') = 'Punjab', false), 'detail', left(q::text, 300));

  -- Q18: bad input is refused with VALIDATION_FAILED
  begin
    perform public.quote_cart('{"not":"a list"}'::jsonb);
    v_caught := 'NO ERROR';
  exception when others then v_caught := sqlerrm;
  end;
  v_res := v_res || jsonb_build_object('name', 'Q18 items that are not a list are refused', 'ok', coalesce(v_caught like 'VALIDATION_FAILED%', false), 'detail', v_caught);
  begin
    perform public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v1, 'quantity', 0)));
    v_caught := 'NO ERROR';
  exception when others then v_caught := sqlerrm;
  end;
  v_res := v_res || jsonb_build_object('name', 'Q19 quantity 0 is refused', 'ok', coalesce(v_caught like 'VALIDATION_FAILED%', false), 'detail', v_caught);

  -- ===== stock functions ======================================================
  insert into public.orders (order_number, customer_name, contact_email, contact_phone, idempotency_key, payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('ZZSMOKE-1', 'ZZ Smoke', 'zz@example.com', '9999999999', gen_random_uuid(), 'online', 100, 100, '{}'::jsonb, true) returning id into v_o1;
  insert into public.orders (order_number, customer_name, contact_email, contact_phone, idempotency_key, payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('ZZSMOKE-2', 'ZZ Smoke', 'zz@example.com', '9999999999', gen_random_uuid(), 'online', 100, 100, '{}'::jsonb, true) returning id into v_o2;

  -- S1: reserve holds stock; the quote then sees it as out of stock
  perform public.reserve_stock(v_o1, jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 2)));
  select i.reserved into v_cnt from public.inventory i where i.variant_id = v_v2;
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 1)));
  v_res := v_res || jsonb_build_object('name', 'S1 reserve_stock holds 2; quote now says out_of_stock',
    'ok', coalesce(v_cnt = 2 and (q #>> '{lines,0,issues,0}') = 'out_of_stock', false), 'detail', 'reserved=' || v_cnt);

  -- S2: same call again changes nothing
  v_r := public.reserve_stock(v_o1, jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 2)));
  select i.reserved into v_cnt from public.inventory i where i.variant_id = v_v2;
  v_res := v_res || jsonb_build_object('name', 'S2 reserving twice is safe (still 2)', 'ok', coalesce(v_cnt = 2 and (v_r #>> '{items,0,result}') = 'already_active', false), 'detail', left(v_r::text, 200));

  -- S3: a second order cannot take stock that is held
  begin
    perform public.reserve_stock(v_o2, jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 1)));
    v_caught := 'NO ERROR';
  exception when others then v_caught := sqlerrm;
  end;
  v_res := v_res || jsonb_build_object('name', 'S3 no overselling: OUT_OF_STOCK for the second order', 'ok', coalesce(v_caught like 'OUT_OF_STOCK%', false), 'detail', v_caught);

  -- S4: release gives it back; releasing twice is safe
  v_r := public.release_stock(v_o1);
  select i.reserved into v_cnt from public.inventory i where i.variant_id = v_v2;
  q2 := public.release_stock(v_o1);
  v_res := v_res || jsonb_build_object('name', 'S4 release_stock returns the stock; a second release does nothing',
    'ok', coalesce((v_r ->> 'released')::integer = 1 and v_cnt = 0 and (q2 ->> 'released')::integer = 0, false), 'detail', left(v_r::text || q2::text, 200));

  -- S5: re-reserve from the order after a release is allowed; convert makes it SOLD and writes the ledger row
  insert into public.order_items (order_id, variant_id, product_name, sku, color, size, unit_price_minor, quantity, line_subtotal_minor, is_demo)
  values (v_o1, v_v2, 'ZZ Smoke Tee', 'ZZ-SMOKE-2', 'White', 'L', 50000, 2, 100000, true);
  perform public.reserve_stock(v_o1);   -- no items given: uses the order's own items
  v_r := public.convert_stock(v_o1);
  select i.on_hand, i.reserved into v_n, v_n2 from public.inventory i where i.variant_id = v_v2;
  select count(*) into v_cnt from public.inventory_movements m where m.variant_id = v_v2 and m.reason = 'sale' and m.reference_id = v_o1 and m.delta = -2;
  v_res := v_res || jsonb_build_object('name', 'S5 convert_stock: on_hand 0, reserved 0, one ledger row (-2)',
    'ok', coalesce(v_n = 0 and v_n2 = 0 and v_cnt = 1 and (v_r ->> 'converted')::integer = 1, false), 'detail', 'on_hand=' || v_n || ' reserved=' || v_n2 || ' movements=' || v_cnt);
  q2 := public.convert_stock(v_o1);
  select count(*) into v_cnt from public.inventory_movements m where m.variant_id = v_v2 and m.reason = 'sale' and m.reference_id = v_o1;
  v_res := v_res || jsonb_build_object('name', 'S6 converting twice is safe (still one ledger row)',
    'ok', coalesce((q2 ->> 'already_converted')::boolean and v_cnt = 1, false), 'detail', left(q2::text, 200));

  -- S7: cannot convert after a release
  perform public.reserve_stock(v_o2, jsonb_build_array(jsonb_build_object('variant_id', v_v1, 'quantity', 1)));
  perform public.release_stock(v_o2);
  begin
    perform public.convert_stock(v_o2);
    v_caught := 'NO ERROR';
  exception when others then v_caught := sqlerrm;
  end;
  v_res := v_res || jsonb_build_object('name', 'S7 convert after release is refused: RESERVATION_EXPIRED', 'ok', coalesce(v_caught like 'RESERVATION_EXPIRED%', false), 'detail', v_caught);

  -- S8: re-reserve after release works (late-payment case, D10)
  perform public.reserve_stock(v_o2, jsonb_build_array(jsonb_build_object('variant_id', v_v1, 'quantity', 1)));
  select i.reserved into v_cnt from public.inventory i where i.variant_id = v_v1;
  v_res := v_res || jsonb_build_object('name', 'S8 re-reserve after release works (reserved 1)', 'ok', coalesce(v_cnt = 1, false), 'detail', 'reserved=' || v_cnt);

  -- S9: visitors cannot call the stock functions
  begin
    set local role anon;
    perform public.reserve_stock(v_o2, null, null);
    v_caught := 'NO ERROR';
  exception when others then v_caught := sqlerrm;
  end;
  reset role;
  v_res := v_res || jsonb_build_object('name', 'S9 a visitor (anon) is denied reserve_stock',
    'ok', coalesce(v_caught like 'permission denied for function%', false), 'detail', v_caught);

  -- ===== coupon guessing limit =================================================
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);   -- pretend to be a visitor
  for i in 1..21 loop
    q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_v2, 'quantity', 1)), 'ZZSMOKE10');
    if i = 1 then v_first := q #>> '{coupon,error_code}'; end if;
    v_last := q #>> '{coupon,error_code}';
  end loop;
  perform set_config('request.jwt.claims', '', true);
  v_res := v_res || jsonb_build_object('name', 'R1 a visitor may try 20 coupon codes; the 21st is RATE_LIMITED',
    'ok', coalesce(v_first is null and v_last = 'RATE_LIMITED', false), 'detail', 'first=' || coalesce(v_first, 'ok') || ' last=' || coalesce(v_last, 'ok'));

  -- ===== report (always rolls everything back by raising an error) =============
  select count(*), count(*) filter (where not (r ->> 'ok')::boolean) into v_cnt, v_fail from jsonb_array_elements(v_res) r;
  if v_fail = 0 then
    v_msg := 'ALL ' || v_cnt || ' CHECKS PASSED. (This red message is on purpose: it rolled back all test data. Nothing was saved.)';
  else
    v_msg := 'FAILED ' || v_fail || ' of ' || v_cnt || ' checks: ' ||
             (select string_agg((r ->> 'name') || ' -> ' || coalesce(r ->> 'detail', ''), ' || ') from jsonb_array_elements(v_res) r where not (r ->> 'ok')::boolean);
  end if;
  raise exception '%', v_msg;
end;
$$;

-- END OF FILE
