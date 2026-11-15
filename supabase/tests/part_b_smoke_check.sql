-- Smart Fashion | Phase 1 step 3 part B | 008 one-off check for create_order_tx, transition_order, expiry, numbers, reviews, audit
-- HOW TO USE: Supabase > SQL Editor > New query > paste this whole file > Run (development project only).
-- EXPECTED RESULT: a RED error whose text starts with "ALL <n> CHECKS PASSED". That error is on purpose: it undoes every test row.
-- If the message starts with "FAILED" (or is any other error), copy the WHOLE message to Claude and do not edit the SQL.
-- Everything is created inside one block and rolled back; nothing stays in your database. (Only a temporary helper function
-- called sf_ins is created for this session; it disappears when the SQL Editor session ends.)
-- It builds its own test product, shipping zone, PIN codes, tax class and coupon, using the same table columns quote_cart reads.

create or replace function pg_temp.sf_ins(p_table regclass, p_data jsonb)
returns void language plpgsql as $$
declare v_cols text; v_fill jsonb; v_all jsonb;
begin
  -- 1) required columns (NOT NULL, no default) that this script does not know about get a harmless dummy value
  select coalesce(jsonb_object_agg(a.attname,
           case when t.typname in ('text', 'varchar', 'bpchar') then to_jsonb('smoke test'::text)
                when t.typname in ('int2', 'int4', 'int8', 'numeric') then to_jsonb(0)
                when t.typname = 'bool' then to_jsonb(false)
                when t.typname in ('timestamptz', 'timestamp') then to_jsonb(now())
                when t.typname = 'uuid' then to_jsonb(gen_random_uuid())
                when t.typname in ('jsonb', 'json') then '{}'::jsonb
           end), '{}'::jsonb)
    into v_fill
  from pg_attribute a
  join pg_type t on t.oid = a.atttypid
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped and a.attnotnull
    and d.adbin is null and a.attidentity = '' and a.attgenerated = '' and not (p_data ? a.attname);
  v_all := jsonb_strip_nulls(v_fill) || p_data;
  -- 2) insert only keys that are real columns; every other column gets its normal default
  select string_agg(quote_ident(a.attname), ', ') into v_cols
  from jsonb_object_keys(v_all) k
  join pg_attribute a on a.attrelid = p_table and a.attname = k and a.attnum > 0 and not a.attisdropped;
  execute format('insert into %s (%s) select %s from jsonb_populate_record(null::%s, $1)', p_table, v_cols, v_cols, p_table) using v_all;
end $$;

do $$
declare
  n          integer := 0;
  skipped    text := '';
  V          constant uuid := 'aaaaaaaa-0000-0000-0000-0000000b0003';
  P          constant uuid := 'aaaaaaaa-0000-0000-0000-0000000b0001';
  C          constant uuid := 'aaaaaaaa-0000-0000-0000-0000000b0002';
  TC         constant uuid := 'aaaaaaaa-0000-0000-0000-0000000b0004';
  Z          constant uuid := 'aaaaaaaa-0000-0000-0000-0000000b0005';
  v_user     uuid := gen_random_uuid();
  cust       jsonb := '{"name":"Smoke Test","email":"smoke@example.invalid","phone":"9999999999"}';
  adr        jsonb := '{"full_name":"Smoke Test","phone":"9999999999","line1":"1 Test Road","city":"Khanna","state":"Punjab","pincode":"141401","evil":"x"}';
  k          uuid;
  r          jsonb;
  r2         jsonb;
  inv        record;
  o          record;
  msg        text;
  o1 uuid; o2 uuid; o3 uuid; o4 uuid; o5 uuid;
  oi uuid;
begin
  -- ---------- test data ----------
  perform pg_temp.sf_ins('public.tax_classes', jsonb_build_object('id',TC,'code','zz_smoke_tax','name','Smoke tax','rate_bp',500,'hsn_code','6203','is_demo',true));
  insert into public.settings_public (key, value) values ('cod_charge_minor','5000'::jsonb), ('seller_state','"Punjab"'::jsonb)
    on conflict (key) do update set value = excluded.value;
  perform pg_temp.sf_ins('public.shipping_zones', jsonb_build_object('id',Z,'name','Smoke zone','is_active',true,'is_demo',true));
  perform pg_temp.sf_ins('public.shipping_rates', jsonb_build_object('zone_id',Z,'name','Smoke standard','method','standard','charge_minor',9900,'free_above_minor',500000,
           'estimated_min_days',3,'estimated_max_days',5,'is_active',true,'is_demo',true));
  delete from public.serviceable_pincodes where pincode in ('141401','560001');
  perform pg_temp.sf_ins('public.serviceable_pincodes', jsonb_build_object('pincode','141401','zone_id',Z,'state','Punjab','cod_available',true,'is_active',true,'is_demo',true));
  perform pg_temp.sf_ins('public.serviceable_pincodes', jsonb_build_object('pincode','560001','zone_id',Z,'state','Karnataka','cod_available',false,'is_active',true,'is_demo',true));
  insert into public.products (id, slug, name, base_price_minor, status, tax_class_id, is_demo)
    values (P, 'zz-smoke-b', 'Smoke product B', 100000, 'published', TC, true);
  insert into public.product_colors (id, product_id, slug, name, is_demo) values (C, P, 'blue', 'Blue', true);
  insert into public.product_variants (id, product_id, color_id, sku, size, is_demo) values (V, P, C, 'ZZ-SMOKE-B-M', 'M', true);
  insert into public.product_images (product_id, color_id, path_480, path_960, path_1600, width, height, alt_text, is_demo)
    values (P, null, 'smoke/480.webp', 'smoke/960.webp', 'smoke/1600.webp', 100, 100, 'smoke', true);
  insert into public.inventory (variant_id, on_hand, is_demo) values (V, 10, true);
  delete from public.coupons where lower(code) = 'zzsmoke10';
  perform pg_temp.sf_ins('public.coupons', jsonb_build_object('code','ZZSMOKE10','discount_type','percent','discount_value',1000,
           'usage_limit_per_user',1,'is_active',true,'is_demo',true));
  insert into public.settings_private (key, value) values ('cod_needs_staff_confirmation','false'::jsonb)
    on conflict (key) do update set value = excluded.value;
  delete from public.settings_private where key = 'cod_confirmation_hours';

  -- a test customer (the sign-up trigger should give it a profile)
  begin
    insert into auth.users (id, email) values (v_user, 'smoke-' || v_user || '@example.invalid');
  exception when others then
    skipped := skipped || ' [customer tests: could not create a test user: ' || sqlerrm || ']';
    v_user := null;
  end;

  -- ---------- numbers ----------
  n := n + 1; if not coalesce((private.next_order_number() ~ '^SF-[0-9]{6,}$'), false) then raise exception 'FAILED: %', 'order number format'; end if;
  n := n + 1; if not coalesce((private.next_ticket_number() ~ '^TK-[0-9]{6,}$'), false) then raise exception 'FAILED: %', 'ticket number format'; end if;
  n := n + 1; if not coalesce((private.next_invoice_number('2027-02-10'::timestamptz) ~ '^SF/2026-27/[0-9]{6}$'), false) then raise exception 'FAILED: %', 'invoice number financial year Feb 2027'; end if;
  n := n + 1; if not coalesce((private.next_invoice_number('2026-04-02'::timestamptz) ~ '^SF/2026-27/[0-9]{6}$'), false) then raise exception 'FAILED: %', 'invoice number financial year Apr 2026'; end if;
  n := n + 1; if not coalesce((private.next_invoice_number('2026-03-31'::timestamptz) ~ '^SF/2025-26/[0-9]{6}$'), false) then raise exception 'FAILED: %', 'invoice number new year starts 1 April'; end if;

  -- ---------- profile trigger ----------
  if v_user is not null then
    n := n + 1; if not coalesce((exists (select 1 from public.profiles where id = v_user)), false) then raise exception 'FAILED: %', 'profile created at sign-up'; end if;
  end if;

  -- ---------- create_order_tx: online order ----------
  k := gen_random_uuid();
  r := public.create_order_tx(k, jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',2,'price',1)), cust, adr, null, null, 'standard', 'online', v_user);
  o1 := (r ->> 'order_id')::uuid;
  n := n + 1; if not coalesce((r ->> 'order_status' = 'pending_payment' and not (r ->> 'already_exists')::boolean), false) then raise exception 'FAILED: %', 'online order starts as pending_payment'; end if;
  n := n + 1; if not coalesce(((r ->> 'total_minor')::bigint = 209900), false) then raise exception 'FAILED: %', 'total = 2 x 1000.00 + 99.00 shipping'; end if;
  select * into inv from public.inventory where variant_id = V;
  n := n + 1; if not coalesce((inv.reserved = 2 and inv.on_hand = 10), false) then raise exception 'FAILED: %', 'stock reserved, not yet sold'; end if;
  select * into o from public.orders where id = o1;
  n := n + 1; if not coalesce((o.order_number ~ '^SF-' and o.shipping_address ? 'line1' and not (o.shipping_address ? 'evil')), false) then raise exception 'FAILED: %', 'order number set; only known address fields stored'; end if;
  n := n + 1; if not coalesce(((select sum(line_subtotal_minor) from public.order_items where order_id = o1) = o.subtotal_minor), false) then raise exception 'FAILED: %', 'item lines add up to the subtotal'; end if;
  n := n + 1; if not coalesce(((select image_path from public.order_items where order_id = o1) = 'smoke/480.webp'), false) then raise exception 'FAILED: %', 'item snapshot has the image'; end if;
  n := n + 1; if not coalesce(((select tax_rate_bp from public.order_items where order_id = o1) = 500), false) then raise exception 'FAILED: %', 'item snapshot has the tax rate'; end if;
  n := n + 1; if not coalesce((r ->> 'expires_at' is not null), false) then raise exception 'FAILED: %', 'reservation has an expiry time'; end if;
  n := n + 1; if not coalesce((o.total_minor = o.subtotal_minor - o.discount_total_minor + o.shipping_charge_minor + o.cod_charge_minor), false) then raise exception 'FAILED: %', 'order total rule'; end if;

  -- same key again
  r2 := public.create_order_tx(k, '[]'::jsonb, cust, adr, null, null, 'standard', 'online', v_user);
  n := n + 1; if not coalesce(((r2 ->> 'already_exists')::boolean and r2 ->> 'order_id' = r ->> 'order_id'), false) then raise exception 'FAILED: %', 'same idempotency key returns the same order'; end if;
  n := n + 1; if not coalesce(((select count(*) from public.orders where idempotency_key = k) = 1), false) then raise exception 'FAILED: %', 'only one order for that key'; end if;
  select * into inv from public.inventory where variant_id = V;
  n := n + 1; if not coalesce((inv.reserved = 2), false) then raise exception 'FAILED: %', 'repeat request did not reserve stock twice'; end if;

  -- price changed / out of stock / nothing left behind
  begin
    perform public.create_order_tx(gen_random_uuid(), jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',1)), cust, adr, null, null, 'standard', 'online', v_user, null, 1);
    raise exception 'FAILED: price change was not detected';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg like 'FAILED%' then raise; end if;
    n := n + 1; if not coalesce((msg like 'PRICE_CHANGED%'), false) then raise exception 'FAILED: %', 'wrong expected total raises PRICE_CHANGED'; end if;
  end;
  begin
    perform public.create_order_tx(gen_random_uuid(), jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',9)), cust, adr, null, null, 'standard', 'online', v_user);
    raise exception 'FAILED: too many items were accepted';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg like 'FAILED%' then raise; end if;
    n := n + 1; if not coalesce((msg like 'OUT_OF_STOCK%'), false) then raise exception 'FAILED: %', 'more than the available stock raises OUT_OF_STOCK'; end if;
  end;
  n := n + 1; if not coalesce(((select count(*) from public.orders where contact_email = 'smoke@example.invalid') = 1), false) then raise exception 'FAILED: %', 'failed attempts left no order behind'; end if;

  -- ---------- COD ----------
  r := public.create_order_tx(gen_random_uuid(), jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',1)), cust, adr, null, null, 'standard', 'cod');
  o2 := (r ->> 'order_id')::uuid;
  n := n + 1; if not coalesce((r ->> 'order_status' = 'confirmed'), false) then raise exception 'FAILED: %', 'COD order is confirmed straight away'; end if;
  select * into inv from public.inventory where variant_id = V;
  n := n + 1; if not coalesce((inv.on_hand = 9 and inv.reserved = 2), false) then raise exception 'FAILED: %', 'COD order: stock sold'; end if;
  n := n + 1; if not coalesce(((select cod_charge_minor from public.orders where id = o2) = 5000), false) then raise exception 'FAILED: %', 'COD charge applied'; end if;
  n := n + 1; if not coalesce(((select count(*) from public.payments where order_id = o2 and provider = 'cod') = 1), false) then raise exception 'FAILED: %', 'COD payment row written'; end if;
  begin
    perform public.create_order_tx(gen_random_uuid(), jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',1)), cust,
            adr || '{"pincode":"560001"}', null, null, 'standard', 'cod');
    raise exception 'FAILED: COD accepted where it is not available';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg like 'FAILED%' then raise; end if;
    n := n + 1; if not coalesce((msg like 'VALIDATION_FAILED%cod_not_available%'), false) then raise exception 'FAILED: %', 'COD refused at a PIN without COD'; end if;
  end;

  -- ---------- coupon ----------
  r := public.create_order_tx(gen_random_uuid(), jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',2)), cust, adr, null, 'zzsmoke10', 'standard', 'online', v_user);
  o3 := (r ->> 'order_id')::uuid;
  select * into o from public.orders where id = o3;
  n := n + 1; if not coalesce((o.discount_total_minor = 20000 and o.coupon_code = 'ZZSMOKE10'), false) then raise exception 'FAILED: %', 'coupon: 10% of 2000.00'; end if;
  n := n + 1; if not coalesce(((select sum(line_discount_minor) from public.order_items where order_id = o3) = 20000), false) then raise exception 'FAILED: %', 'coupon: line discounts add up'; end if;
  n := n + 1; if not coalesce(((select status from public.coupon_redemptions where order_id = o3) = 'pending'), false) then raise exception 'FAILED: %', 'coupon redemption is pending'; end if;
  begin
    perform public.create_order_tx(gen_random_uuid(), jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',1)), cust, adr, null, 'ZZSMOKE10', 'standard', 'online', v_user);
    raise exception 'FAILED: coupon used twice';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg like 'FAILED%' then raise; end if;
    n := n + 1; if not coalesce((msg like 'COUPON_ALREADY_USED%'), false) then raise exception 'FAILED: %', 'per-person coupon limit enforced'; end if;
  end;
  begin
    perform public.create_order_tx(gen_random_uuid(), jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',1)), cust, adr, null, 'NOPE-CODE', 'standard', 'online', v_user);
    raise exception 'FAILED: bad coupon accepted';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg like 'FAILED%' then raise; end if;
    n := n + 1; if not coalesce((msg like 'COUPON_INVALID%'), false) then raise exception 'FAILED: %', 'unknown coupon is refused'; end if;
  end;

  -- ---------- transition_order ----------
  r := public.transition_order(o1, 'confirmed', null, null, 'webhook');
  n := n + 1; if not coalesce(((r ->> 'changed')::boolean), false) then raise exception 'FAILED: %', 'pending -> confirmed'; end if;
  select * into inv from public.inventory where variant_id = V;
  n := n + 1; if not coalesce((inv.reserved = 2 and inv.on_hand = 7), false) then raise exception 'FAILED: %', 'confirming sold the held stock'; end if;   -- 10 -1 (COD) -2 (o1); o3 still holds 2
  r := public.transition_order(o1, 'confirmed');
  n := n + 1; if not coalesce((not (r ->> 'changed')::boolean), false) then raise exception 'FAILED: %', 'repeating a transition changes nothing'; end if;
  begin perform public.transition_order(o1, 'delivered'); raise exception 'FAILED: illegal move allowed';
  exception when others then get stacked diagnostics msg = message_text; if msg like 'FAILED%' then raise; end if;
    n := n + 1; if not coalesce((msg like 'VALIDATION_FAILED%'), false) then raise exception 'FAILED: %', 'confirmed -> delivered is refused'; end if; end;
  begin perform public.transition_order(o1, 'cancelled'); raise exception 'FAILED: cancel without reason allowed';
  exception when others then get stacked diagnostics msg = message_text; if msg like 'FAILED%' then raise; end if;
    n := n + 1; if not coalesce((msg like 'VALIDATION_FAILED%reason%'), false) then raise exception 'FAILED: %', 'cancel needs a reason'; end if; end;
  perform public.transition_order(o1, 'processing', null, null, 'staff');
  perform public.transition_order(o1, 'packed', null, null, 'staff');
  if v_user is not null then
    r := public.transition_order(o1, 'cancelled', 'changed my mind', v_user, 'customer');
    n := n + 1; if not coalesce(((r ->> 'requested')::boolean and (select order_status from public.orders where id = o1) = 'packed'), false) then raise exception 'FAILED: %', 'customer cancel after packing is only a request'; end if;
    n := n + 1; if not coalesce(((select requires_attention from public.orders where id = o1)), false) then raise exception 'FAILED: %', 'that request flags the order for staff'; end if;
    begin perform public.transition_order(o1, 'cancelled', 'x', gen_random_uuid(), 'customer'); raise exception 'FAILED: other customer allowed';
    exception when others then get stacked diagnostics msg = message_text; if msg like 'FAILED%' then raise; end if;
      n := n + 1; if not coalesce((msg like 'NOT_FOUND%'), false) then raise exception 'FAILED: %', 'another customer cannot touch the order'; end if; end;
  end if;
  perform public.transition_order(o1, 'shipped', null, null, 'staff');
  n := n + 1; if not coalesce(((select invoice_number from public.orders where id = o1) ~ '^SF/'), false) then raise exception 'FAILED: %', 'shipping assigns the invoice number'; end if;
  begin perform public.transition_order(o1, 'cancelled', 'x', null, 'staff'); raise exception 'FAILED: shipped order cancelled';
  exception when others then get stacked diagnostics msg = message_text; if msg like 'FAILED%' then raise; end if;
    n := n + 1; if not coalesce((msg like 'VALIDATION_FAILED%'), false) then raise exception 'FAILED: %', 'shipped orders cannot be cancelled'; end if; end;
  perform public.transition_order(o1, 'delivered', null, null, 'staff');
  n := n + 1; if not coalesce(((select delivered_at from public.orders where id = o1) is not null), false) then raise exception 'FAILED: %', 'delivered time set'; end if;

  -- reviews (needs the delivered order and a customer)
  if v_user is not null then
    n := n + 1; if not coalesce(((public.check_review_eligibility(P, v_user) ->> 'eligible')::boolean), false) then raise exception 'FAILED: %', 'delivered buyer may review'; end if;
    select id into oi from public.order_items where order_id = o1 limit 1;
    insert into public.reviews (product_id, user_id, order_item_id, rating, idempotency_key, status, is_demo)
      values (P, v_user, oi, 4, gen_random_uuid(), 'pending', true);
    n := n + 1; if not coalesce(((select rating_count from public.products where id = P) = 0), false) then raise exception 'FAILED: %', 'pending review is not counted'; end if;
    update public.reviews set status = 'approved' where product_id = P and user_id = v_user;
    n := n + 1; if not coalesce(((select rating_avg from public.products where id = P) = 4.00 and (select rating_count from public.products where id = P) = 1), false) then raise exception 'FAILED: %', 'approved review updates the rating cache'; end if;
    n := n + 1; if not coalesce(((public.check_review_eligibility(P, v_user) ->> 'reason') = 'already_reviewed'), false) then raise exception 'FAILED: %', 'second review is refused'; end if;
    delete from public.reviews where product_id = P and user_id = v_user;
    n := n + 1; if not coalesce(((select rating_count from public.products where id = P) = 0), false) then raise exception 'FAILED: %', 'deleting the review resets the cache'; end if;
  end if;
  n := n + 1; if not coalesce(((public.check_review_eligibility(P, gen_random_uuid()) ->> 'reason') = 'not_purchased'), false) then raise exception 'FAILED: %', 'a stranger has not purchased'; end if;

  -- cancel after confirm puts stock back, once; staff reason hidden from customer event
  update public.orders set payment_status = 'paid' where id = o2;
  perform public.transition_order(o2, 'cancelled', 'fraud suspected', null, 'staff');
  select * into inv from public.inventory where variant_id = V;
  n := n + 1; if not coalesce((inv.on_hand = 8), false) then raise exception 'FAILED: %', 'cancelling a confirmed order put its stock back'; end if;
  n := n + 1; if not coalesce(((select requires_attention from public.orders where id = o2)), false) then raise exception 'FAILED: %', 'cancelled paid order flagged for refund'; end if;
  n := n + 1; if not coalesce(((select reason from public.order_events where order_id = o2 and event_type = 'status_changed' and to_status = 'cancelled') is null), false) then raise exception 'FAILED: %', 'staff reason is not in the customer-visible event'; end if;
  perform public.transition_order(o2, 'cancelled', 'again', null, 'staff');
  select * into inv from public.inventory where variant_id = V;
  n := n + 1; if not coalesce((inv.on_hand = 8), false) then raise exception 'FAILED: %', 'cancelling twice does not restock twice'; end if;

  -- ---------- expiry ----------
  n := n + 1; if not coalesce(((select order_status from public.orders where id = o3) = 'pending_payment'), false) then raise exception 'FAILED: %', 'coupon order still waiting for payment'; end if;
  update public.stock_reservations set expires_at = now() - interval '1 minute' where order_id = o3;
  r := public.release_expired_reservations();
  n := n + 1; if not coalesce(((r ->> 'expired')::int >= 1), false) then raise exception 'FAILED: %', 'expiry job found the timed-out order'; end if;
  n := n + 1; if not coalesce(((select order_status from public.orders where id = o3) = 'expired'), false) then raise exception 'FAILED: %', 'timed-out order is expired'; end if;
  n := n + 1; if not coalesce(((select status from public.coupon_redemptions where order_id = o3) = 'released'), false) then raise exception 'FAILED: %', 'its coupon use is freed'; end if;
  select * into inv from public.inventory where variant_id = V;
  n := n + 1; if not coalesce((inv.reserved = 0), false) then raise exception 'FAILED: %', 'its stock is released'; end if;
  r := public.release_expired_reservations();
  n := n + 1; if not coalesce(((r ->> 'expired')::int = 0), false) then raise exception 'FAILED: %', 'running the expiry job again does nothing'; end if;

  -- COD waiting for staff is held longer
  update public.settings_private set value = 'true'::jsonb where key = 'cod_needs_staff_confirmation';
  r := public.create_order_tx(gen_random_uuid(), jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',1)), cust, adr, null, null, 'standard', 'cod');
  n := n + 1; if not coalesce((r ->> 'order_status' = 'awaiting_confirmation'), false) then raise exception 'FAILED: %', 'COD waits for staff when the setting is on'; end if;
  n := n + 1; if not coalesce(((r ->> 'expires_at')::timestamptz > now() + interval '70 hours'), false) then raise exception 'FAILED: %', 'it is held for about 72 hours'; end if;
  update public.settings_public set value = value where key = 'seller_state';   -- no-op, keeps the setting touched
  delete from public.settings_public where key = 'cod_charge_minor';
  begin
    perform public.create_order_tx(gen_random_uuid(), jsonb_build_array(jsonb_build_object('variant_id',V,'quantity',1)), cust, adr, null, null, 'standard', 'cod');
    raise exception 'FAILED: order accepted without a COD charge setting';
  exception when others then
    get stacked diagnostics msg = message_text;
    if msg like 'FAILED%' then raise; end if;
    n := n + 1; if not coalesce((msg like 'CONFIG_MISSING%'), false) then raise exception 'FAILED: %', 'missing store setup refuses the order'; end if;
  end;

  -- ---------- audit ----------
  update public.tax_classes set rate_bp = 1200 where id = TC;
  n := n + 1; if not coalesce((exists (select 1 from public.audit_log where entity_type = 'tax_classes' and entity_id = TC::text and action = 'update' and summary -> 'after' ->> 'rate_bp' = '1200')), false) then raise exception 'FAILED: %', 'audit log records a tax-rate change'; end if;
  n := n + 1; if not coalesce((exists (select 1 from public.audit_log where entity_type = 'orders' and entity_id = o1::text and summary -> 'after' ->> 'order_status' = 'delivered')), false) then raise exception 'FAILED: %', 'audit log records the order status change'; end if;
  n := n + 1; if not coalesce((not exists (select 1 from public.audit_log where entity_type = 'orders' and entity_id = o1::text and (summary::text like '%smoke@example.invalid%' or summary::text like '%Test Road%'))), false) then raise exception 'FAILED: %', 'audit log holds no email or address'; end if;

  raise exception 'ALL % CHECKS PASSED (everything was rolled back on purpose).%', n,
    case when skipped = '' then '' else ' SKIPPED:' || skipped end;
end $$;

-- END OF FILE
