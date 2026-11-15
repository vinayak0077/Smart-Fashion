-- Smart Fashion | Phase 1 step 6 | t04_webhook_transitions.sql (PLAN P1-D file 011)
-- Database side of payment webhooks and order states:
--   * payment_events: a replayed event (same provider + event id) is refused by the database, so it changes nothing.
--   * payments: an online payment cannot be "paid" without a verified signature or paid_at; one payment id is stored once.
--   * order states: EVERY move that the state table does not allow is refused (all 60 of them), finished orders have no way out,
--     a late payment cannot revive an expired or cancelled order, customers can only do what they are allowed to,
--     and the normal path confirmed > processing > packed > shipped > delivered works (invoice number at "shipped").
-- The Edge Function itself (signature check, retry answers) is TypeScript and is not tested here.
-- Run in the Supabase SQL Editor of the DEVELOPMENT project only. It builds its own test rows (names start with T04 / t04,
-- PIN code 999971) and ends with a red error on purpose, which undoes every row.
-- EXPECT a red error that starts with "ALL <n> CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
-- NOT RUN by the author (no database in the author's workspace): it counts as "written", not "passed", until you run it.

create or replace function pg_temp.t04_ok(p_cond boolean, p_label text, p_got text default null)
returns void language plpgsql as $f$
begin
  if p_cond is not true then
    raise exception 'FAILED: % (got: %)', p_label, coalesce(p_got, 'n/a');
  end if;
  perform set_config('t04.n', (coalesce(nullif(current_setting('t04.n', true), ''), '0')::int + 1)::text, true);
end $f$;

create or replace function pg_temp.t04_it(p_variant uuid, p_qty integer)
returns jsonb language sql as $f$
  select jsonb_build_array(jsonb_build_object('variant_id', p_variant, 'quantity', p_qty));
$f$;

-- runs one statement; returns 'ok' or '<sqlstate>|<message>'
create or replace function pg_temp.t04_err(p_sql text)
returns text language plpgsql as $f$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || '|' || sqlerrm;
end $f$;

do $t04$
declare
  v_addr   jsonb := jsonb_build_object('full_name', 'T04 Buyer', 'phone', '9876543210', 'line1', '1 Test Road',
                                       'city', 'Testville', 'state', 'T04 State', 'pincode', '999971');
  v_cust   jsonb := jsonb_build_object('name', 'T04 Buyer', 'email', 't04.buyer@example.com', 'phone', '9876543210');
  v_tc uuid; v_zone uuid; v_prod uuid; v_color uuid; v_va uuid;
  v_oa uuid; v_ob uuid; v_oc uuid; v_oc2 uuid; v_oc3 uuid; v_od uuid; v_oe uuid;
  v_prof   uuid;
  v_has_prof boolean;
  v_skip   integer := 0;
  v_statuses text[] := array['pending_payment','awaiting_confirmation','confirmed','processing','packed','shipped','delivered','cancelled','expired'];
  rec      record;
  e        text;
  t        jsonb;
  v_try    integer := 0;
  v_bad    integer := 0;
  v_badtxt text := '';
  v_inv1   text;
  v_inv2   text;
  v_n      integer;
begin
  -- =====================================================================
  -- SETUP
  -- =====================================================================
  insert into public.tax_classes (code, name, hsn_code, rate_bp, is_demo) values ('t04_gst', 'T04 test GST', '6109', 500, true) returning id into v_tc;
  insert into public.products (slug, name, status, base_price_minor, tax_class_id, is_demo)
  values ('t04-tee', 'T04 Tee', 'published', 50000, v_tc, true) returning id into v_prod;
  insert into public.product_colors (product_id, slug, name, is_demo) values (v_prod, 'black', 'Black', true) returning id into v_color;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_prod, v_color, 'T04-TEE-A', 'A', true) returning id into v_va;
  insert into public.inventory (variant_id, on_hand, reserved, is_demo) values (v_va, 50, 0, true);
  insert into public.shipping_zones (name, is_demo) values ('T04 zone', true) returning id into v_zone;
  insert into public.shipping_rates (zone_id, method, name, charge_minor, estimated_min_days, estimated_max_days, is_demo)
  values (v_zone, 'standard', 'T04 standard', 5000, 3, 5, true);
  insert into public.serviceable_pincodes (pincode, zone_id, city, state, cod_available, is_demo) values ('999971', v_zone, 'Testville', 'T04 State', true, true);
  insert into public.settings_public (key, value) values ('seller_state', to_jsonb('T04 State'::text)) on conflict (key) do update set value = excluded.value;
  insert into public.settings_public (key, value) values ('cod_charge_minor', to_jsonb(3000)) on conflict (key) do update set value = excluded.value;
  insert into public.settings_private (key, value) values ('stock_reservation_minutes', to_jsonb(30)) on conflict (key) do update set value = excluded.value;

  v_oa := (public.create_order_tx(gen_random_uuid(), pg_temp.t04_it(v_va, 1), v_cust, v_addr, null, null, 'standard', 'online', null, null, null) ->> 'order_id')::uuid;

  -- =====================================================================
  -- A. WEBHOOK INBOX: a replayed event does nothing
  -- =====================================================================
  insert into public.payment_events (provider, provider_event_id, event_type, order_id, payload, signature_valid, processing_status)
  values ('razorpay', 'evt_t04_1', 'payment.captured', v_oa, '{"event":"payment.captured"}'::jsonb, true, 'received');
  e := pg_temp.t04_err($f$insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid, processing_status)
                          values ('razorpay', 'evt_t04_1', 'payment.captured', '{"event":"payment.captured"}'::jsonb, true, 'received')$f$);
  perform pg_temp.t04_ok(e like '23505|%', 'A1 the same event id from the same provider is refused (unique violation 23505)', e);
  perform pg_temp.t04_ok((select count(*) from public.payment_events where provider = 'razorpay' and provider_event_id = 'evt_t04_1') = 1, 'A2 still exactly one stored copy of the event', null);

  e := pg_temp.t04_err($f$insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid)
                          values ('other_provider', 'evt_t04_1', 'x', '{}'::jsonb, true)$f$);
  perform pg_temp.t04_ok(e = 'ok', 'A3 the same id from a DIFFERENT provider is a different event', e);

  update public.payment_events set processing_status = 'failed', processing_note = 'T04 temporary problem' where provider = 'razorpay' and provider_event_id = 'evt_t04_1';
  perform pg_temp.t04_ok((select processing_status from public.payment_events where provider_event_id = 'evt_t04_1' and provider = 'razorpay') = 'failed',
    'A4 a stored event can be marked failed (so a retry from Razorpay is processed again)', null);
  update public.payment_events set processing_status = 'processed', processed_at = now() where provider = 'razorpay' and provider_event_id = 'evt_t04_1';
  perform pg_temp.t04_ok((select processing_status from public.payment_events where provider_event_id = 'evt_t04_1' and provider = 'razorpay') = 'processed', 'A5 ... and then marked processed', null);

  e := pg_temp.t04_err($f$insert into public.payment_events (provider, provider_event_id, event_type, payload, signature_valid, processing_status)
                          values ('razorpay', 'evt_t04_2', 'x', '{}'::jsonb, true, 'done')$f$);
  perform pg_temp.t04_ok(e like '23514|%', 'A6 an unknown processing status is refused (check violation)', e);

  -- =====================================================================
  -- B. PAYMENT ROWS: no "paid" without proof, one payment id stored once
  -- =====================================================================
  e := pg_temp.t04_err(format($f$insert into public.payments (order_id, provider, status, amount_minor, provider_order_id, provider_payment_id, paid_at)
                                 values (%L::uuid, 'razorpay', 'paid', 105000, 'order_t04_a', 'pay_t04_a', now())$f$, v_oa));
  perform pg_temp.t04_ok(e like '23514|%', 'B1 an online payment cannot be "paid" without signature_verified_at', e);
  e := pg_temp.t04_err(format($f$insert into public.payments (order_id, provider, status, amount_minor, provider_order_id, signature_verified_at)
                                 values (%L::uuid, 'razorpay', 'paid', 105000, 'order_t04_a', now())$f$, v_oa));
  perform pg_temp.t04_ok(e like '23514|%', 'B2 a "paid" payment needs paid_at', e);
  e := pg_temp.t04_err(format($f$insert into public.payments (order_id, provider, status, amount_minor, provider_order_id) values (%L::uuid, 'razorpay', 'created', 0, 'order_t04_a')$f$, v_oa));
  perform pg_temp.t04_ok(e like '23514|%', 'B3 an amount of 0 is refused', e);

  insert into public.payments (order_id, provider, status, amount_minor, provider_order_id) values (v_oa, 'razorpay', 'created', 55000, 'order_t04_a');
  update public.payments set status = 'paid', provider_payment_id = 'pay_t04_a', paid_at = now(), signature_verified_at = now() where provider_order_id = 'order_t04_a';
  perform pg_temp.t04_ok((select status from public.payments where provider_order_id = 'order_t04_a') = 'paid', 'B4 a verified, captured payment can be marked paid', null);

  v_ob := (public.create_order_tx(gen_random_uuid(), pg_temp.t04_it(v_va, 1), v_cust, v_addr, null, null, 'standard', 'online', null, null, null) ->> 'order_id')::uuid;
  e := pg_temp.t04_err(format($f$insert into public.payments (order_id, provider, status, amount_minor, provider_order_id, provider_payment_id)
                                 values (%L::uuid, 'razorpay', 'pending', 55000, 'order_t04_b', 'pay_t04_a')$f$, v_ob));
  perform pg_temp.t04_ok(e like '23505|%', 'B5 the same Razorpay payment id cannot be stored for a second payment row', e);

  -- =====================================================================
  -- C. ORDER STATES: every move that is not in the table is refused
  -- =====================================================================
  perform pg_temp.t04_ok((select count(*) from public.order_status_transitions) = 12, 'C1 the state table has exactly the 12 allowed moves', (select count(*)::text from public.order_status_transitions));
  perform pg_temp.t04_ok(not exists (select 1 from public.order_status_transitions where from_status in ('delivered', 'cancelled', 'expired')),
    'C2 delivered, cancelled and expired orders have no way out', null);

  for rec in
    select a.s as from_s, b.s as to_s
    from unnest(v_statuses) as a(s) cross join unnest(v_statuses) as b(s)
    where a.s <> b.s
      and not exists (select 1 from public.order_status_transitions x where x.from_status = a.s and x.to_status = b.s)
    order by a.s, b.s
  loop
    update public.orders set order_status = rec.from_s where id = v_ob;
    e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, %L, 'T04 loop reason', null, 'staff')$f$, v_ob, rec.to_s));
    v_try := v_try + 1;
    if e not like '%|VALIDATION_FAILED: an order cannot move%' then
      v_bad := v_bad + 1;
      v_badtxt := v_badtxt || rec.from_s || ' > ' || rec.to_s || ' (' || left(e, 80) || '); ';
    end if;
    -- and the refusal changed nothing
    if (select order_status from public.orders where id = v_ob) <> rec.from_s then
      v_bad := v_bad + 1;
      v_badtxt := v_badtxt || rec.from_s || ' > ' || rec.to_s || ' CHANGED THE ORDER; ';
    end if;
  end loop;
  perform pg_temp.t04_ok(v_try = 60 and v_bad = 0, 'C3 all 60 moves that are not allowed are refused (tried ' || v_try || ', wrong ' || v_bad || ')', v_badtxt);

  -- late payment: expired and cancelled orders cannot be confirmed again
  update public.orders set order_status = 'expired' where id = v_ob;
  e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'confirmed', null, null, 'webhook')$f$, v_ob));
  perform pg_temp.t04_ok(e like '%|VALIDATION_FAILED%', 'C4 a payment arriving for an EXPIRED order cannot confirm it (staff must decide)', e);
  update public.orders set order_status = 'cancelled' where id = v_ob;
  e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'confirmed', null, null, 'webhook')$f$, v_ob));
  perform pg_temp.t04_ok(e like '%|VALIDATION_FAILED%', 'C5 ... nor a CANCELLED order', e);

  e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'shipped', null, null, 'banana')$f$, v_oa));
  perform pg_temp.t04_ok(e like '%|VALIDATION_FAILED%', 'C6 an unknown actor type is refused', e);
  e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'confirmed', null, null, 'system')$f$, gen_random_uuid()));
  perform pg_temp.t04_ok(e like '%|NOT_FOUND%', 'C7 an order that does not exist => NOT_FOUND', e);

  -- =====================================================================
  -- D. THE NORMAL PATH
  -- =====================================================================
  v_od := (public.create_order_tx(gen_random_uuid(), pg_temp.t04_it(v_va, 2), v_cust, v_addr, null, null, 'standard', 'online', null, null, null) ->> 'order_id')::uuid;
  perform pg_temp.t04_ok((public.transition_order(v_od, 'confirmed', null, null, 'webhook') ->> 'changed')::boolean, 'D1 pending_payment > confirmed', null);
  perform pg_temp.t04_ok((select confirmed_at is not null from public.orders where id = v_od), 'D2 confirmed_at is set', null);
  perform pg_temp.t04_ok((public.transition_order(v_od, 'processing', 'T04 staff reason: picking', null, 'staff') ->> 'changed')::boolean, 'D3 confirmed > processing', null);
  t := public.transition_order(v_od, 'packed', null, null, 'system');
  perform pg_temp.t04_ok((t ->> 'changed')::boolean and (select packed_at is not null from public.orders where id = v_od), 'D4 processing > packed (packed_at set)', t::text);
  e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'delivered', null, null, 'system')$f$, v_od));
  perform pg_temp.t04_ok(e like '%|VALIDATION_FAILED%', 'D5 packed cannot jump straight to delivered', e);
  t := public.transition_order(v_od, 'shipped', null, null, 'system');
  perform pg_temp.t04_ok((t ->> 'changed')::boolean and (select shipped_at is not null from public.orders where id = v_od), 'D6 packed > shipped (shipped_at set)', t::text);
  perform pg_temp.t04_ok((select invoice_number ~ '^SF/[0-9]{4}-[0-9]{2}/[0-9]{6}$' from public.orders where id = v_od), 'D7 an invoice number like SF/2026-27/000001 is issued at "shipped"', (select invoice_number from public.orders where id = v_od));
  perform pg_temp.t04_ok(public.assign_invoice_number(v_od) = (select invoice_number from public.orders where id = v_od), 'D8 asking for the invoice number again returns the same number', null);
  t := public.transition_order(v_od, 'delivered', null, null, 'system');
  perform pg_temp.t04_ok((t ->> 'changed')::boolean and (select delivered_at is not null from public.orders where id = v_od), 'D9 shipped > delivered (delivered_at set)', t::text);
  e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'cancelled', 'T04 too late', null, 'staff')$f$, v_od));
  perform pg_temp.t04_ok(e like '%|VALIDATION_FAILED%', 'D10 a delivered order cannot be cancelled', e);

  perform pg_temp.t04_ok((select count(*) from public.order_events where order_id = v_od and event_type = 'status_changed' and visibility = 'customer') = 5, 'D11 five customer-visible "status_changed" events (one per move)', (select count(*)::text from public.order_events where order_id = v_od and event_type = 'status_changed'));
  perform pg_temp.t04_ok(exists (select 1 from public.order_events where order_id = v_od and event_type = 'status_reason' and visibility = 'staff' and reason = 'T04 staff reason: picking'), 'D12 a staff reason is kept in a staff-only event', null);
  perform pg_temp.t04_ok(not exists (select 1 from public.order_events where order_id = v_od and visibility = 'customer' and reason = 'T04 staff reason: picking'), 'D13 ... and never shown in a customer-visible event', null);

  -- =====================================================================
  -- E. CUSTOMER RULES (need one existing account; skipped when there is none)
  -- =====================================================================
  select id into v_prof from public.profiles order by created_at limit 1;
  v_has_prof := found;
  if v_has_prof then
    v_oc := (public.create_order_tx(gen_random_uuid(), pg_temp.t04_it(v_va, 1), v_cust, v_addr, null, null, 'standard', 'online', v_prof, null, null) ->> 'order_id')::uuid;
    e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'confirmed', null, %L::uuid, 'customer')$f$, v_oc, v_prof));
    perform pg_temp.t04_ok(e like '%|FORBIDDEN%', 'E1 a customer cannot confirm an order', e);
    e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'cancelled', null, %L::uuid, 'customer')$f$, v_oc, v_prof));
    perform pg_temp.t04_ok(e like '%|VALIDATION_FAILED%', 'E2 cancelling needs a reason', e);
    e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'cancelled', 'not mine', %L::uuid, 'customer')$f$, v_oc, gen_random_uuid()));
    perform pg_temp.t04_ok(e like '%|NOT_FOUND%', 'E3 another customer cannot touch this order (NOT_FOUND, not FORBIDDEN)', e);
    e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'cancelled', 'no actor id', null, 'customer')$f$, v_oc));
    perform pg_temp.t04_ok(e like '%|VALIDATION_FAILED%', 'E4 a customer action without the customer id is refused', e);
    v_inv1 := (select on_hand || '/' || reserved from public.inventory where variant_id = v_va);
    t := public.transition_order(v_oc, 'cancelled', 'Changed my mind', v_prof, 'customer');
    v_inv2 := (select on_hand || '/' || reserved from public.inventory where variant_id = v_va);
    perform pg_temp.t04_ok((t ->> 'changed')::boolean and (select order_status from public.orders where id = v_oc) = 'cancelled', 'E5 the owner can cancel an unpaid order with a reason', t::text);
    perform pg_temp.t04_ok(split_part(v_inv2, '/', 2)::int = split_part(v_inv1, '/', 2)::int - 1, 'E6 ... and its stock hold is released', v_inv1 || ' -> ' || v_inv2);

    -- after packing the customer can only ask
    v_oc2 := (public.create_order_tx(gen_random_uuid(), pg_temp.t04_it(v_va, 1), v_cust, v_addr, null, null, 'standard', 'online', v_prof, null, null) ->> 'order_id')::uuid;
    update public.orders set order_status = 'packed' where id = v_oc2;
    t := public.transition_order(v_oc2, 'cancelled', 'Please cancel', v_prof, 'customer');
    perform pg_temp.t04_ok((t ->> 'requested')::boolean and not (t ->> 'changed')::boolean and (select order_status from public.orders where id = v_oc2) = 'packed'
      and (select requires_attention from public.orders where id = v_oc2), 'E7 cancelling a PACKED order only records a request and flags the order', t::text);
    perform pg_temp.t04_ok((select count(*) from public.order_events where order_id = v_oc2 and event_type = 'cancellation_requested') = 1, 'E8 a "cancellation_requested" event is recorded', null);
    t := public.transition_order(v_oc2, 'cancelled', 'Staff agreed', null, 'staff');
    perform pg_temp.t04_ok((t ->> 'changed')::boolean and (select order_status from public.orders where id = v_oc2) = 'cancelled', 'E9 staff can then cancel the packed order', t::text);

    v_oc3 := (public.create_order_tx(gen_random_uuid(), pg_temp.t04_it(v_va, 1), v_cust, v_addr, null, null, 'standard', 'online', v_prof, null, null) ->> 'order_id')::uuid;
    update public.orders set order_status = 'shipped' where id = v_oc3;
    e := pg_temp.t04_err(format($f$select public.transition_order(%L::uuid, 'cancelled', 'too late', %L::uuid, 'customer')$f$, v_oc3, v_prof));
    perform pg_temp.t04_ok(e like '%|VALIDATION_FAILED%', 'E10 a shipped order cannot be cancelled by the customer', e);
  else
    v_skip := 10;
  end if;

  -- =====================================================================
  -- DONE: end on purpose with an error so that every test row is undone
  -- =====================================================================
  v_n := current_setting('t04.n')::int;
  if v_skip > 0 then
    raise exception 'ALL % CHECKS PASSED (% customer checks SKIPPED: no customer account exists yet). This red error is on purpose: it undoes the test data.', v_n, v_skip;
  end if;
  raise exception 'ALL % CHECKS PASSED. This red error is on purpose: it undoes the test data.', v_n;
end
$t04$;

-- END OF FILE
