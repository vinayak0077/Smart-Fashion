-- Smart Fashion | Phase 6 | t05_account_access.sql (PLAN_P6 023)
-- Checks, in the database itself:
--   * A: the return, support and review-adjacent functions: someone else's order or ticket is NOT_FOUND, replays change nothing,
--        return window / delivered / quantity rules, guest tickets link only an order that really belongs to them.
--   * B: a signed-in customer (role "authenticated", with a made-up account) sees ONLY their own orders, returns and tickets, never
--        internal staff notes, never another customer's rows, and cannot write to protected tables or call the server-only functions.
--        A visitor (role "anon") sees none of it.
--   * C: return_restock credits stock ONCE (second call changes nothing, a second ledger row is refused), never before the item was
--        received, and never for a damaged item.
-- The Edge Functions (TypeScript) are not tested here.
-- Run in the Supabase SQL Editor of the DEVELOPMENT project only. It builds its own rows (names start with T05 / t05; two made-up
-- auth users t05.a@example.com and t05.b@example.com) and ends with a red error on purpose, which undoes every row.
-- EXPECT a red error that starts with "ALL <n> CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
-- If it fails earlier (for example on "auth.users"), copy that message too.
-- NOT RUN by the author (no database in the author's workspace): it counts as "written", not "passed", until you run it.
-- Assumption to confirm: customers may read their own orders (P2-12) and their own support requests. A failure on a "sees own"
-- check means that policy is missing, not that the test is wrong.

create or replace function pg_temp.t05_ok(p_cond boolean, p_label text, p_got text default null)
returns void language plpgsql as $f$
begin
  if p_cond is not true then
    raise exception 'FAILED: % (got: %)', p_label, coalesce(p_got, 'n/a');
  end if;
  perform set_config('t05.n', (coalesce(nullif(current_setting('t05.n', true), ''), '0')::int + 1)::text, true);
end $f$;

create or replace function pg_temp.t05_items(p_item uuid, p_qty integer)
returns jsonb language sql as $f$
  select jsonb_build_array(jsonb_build_object('order_item_id', p_item, 'quantity', p_qty));
$f$;

-- runs one statement; returns 'ok' or '<sqlstate>|<message>'
create or replace function pg_temp.t05_err(p_sql text)
returns text language plpgsql as $f$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlstate || '|' || sqlerrm;
end $f$;

do $t05$
declare
  v_a uuid := gen_random_uuid();
  v_b uuid := gen_random_uuid();
  v_tc uuid; v_prod uuid; v_color uuid; v_va uuid;
  v_oa uuid; v_ob uuid; v_oold uuid; v_oship uuid; v_og uuid;
  v_ia uuid; v_ib uuid;
  v_ta uuid; v_tb uuid; v_tg uuid; v_tg2 uuid; v_tx uuid;
  v_ra uuid; v_rb uuid; v_ria uuid; v_rib uuid;
  v_key uuid := gen_random_uuid();
  v_tkey uuid := gen_random_uuid();
  t jsonb; t2 jsonb; e text; n integer;
  v_before integer;
  v_onum_a text; v_onum_b text; v_onum_g text;
  v_probes jsonb;
  v_res jsonb := '{}'::jsonb;
  rec record;
begin
  -- =====================================================================
  -- SETUP (all rows are marked is_demo and rolled back at the end)
  -- =====================================================================
  insert into auth.users (id, aud, role, email, created_at, updated_at)
  values (v_a, 'authenticated', 'authenticated', 't05.a@example.com', now(), now()),
         (v_b, 'authenticated', 'authenticated', 't05.b@example.com', now(), now());
  insert into public.profiles (id, full_name, is_demo) values (v_a, 'T05 Customer A', true), (v_b, 'T05 Customer B', true)
  on conflict (id) do nothing;

  insert into public.settings_public (key, value) values ('return_window_days', to_jsonb(7)) on conflict (key) do update set value = excluded.value;
  insert into public.settings_public (key, value) values ('return_reasons', '["wrong_size","damaged"]'::jsonb) on conflict (key) do update set value = excluded.value;

  insert into public.tax_classes (code, name, hsn_code, rate_bp, is_demo) values ('t05_gst', 'T05 test GST', '6109', 500, true) returning id into v_tc;
  insert into public.products (slug, name, status, base_price_minor, tax_class_id, is_demo)
  values ('t05-tee', 'T05 Tee', 'published', 50000, v_tc, true) returning id into v_prod;
  insert into public.product_colors (product_id, slug, name, is_demo) values (v_prod, 'black', 'Black', true) returning id into v_color;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_prod, v_color, 'T05-TEE-A', 'A', true) returning id into v_va;
  insert into public.inventory (variant_id, on_hand, reserved, is_demo) values (v_va, 50, 0, true);

  -- Orders: A delivered yesterday, B delivered yesterday, A delivered 400 days ago, A shipped (not delivered), a guest order.
  insert into public.orders (customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_method, subtotal_minor, total_minor, shipping_address, user_id, delivered_at, is_demo)
  values ('T05 A', 't05.a@example.com', '9876543210', gen_random_uuid(), 'delivered', 'cod', 100000, 100000, '{}'::jsonb, v_a, now() - interval '1 day', true)
  returning id, order_number into v_oa, v_onum_a;
  insert into public.orders (customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_method, subtotal_minor, total_minor, shipping_address, user_id, delivered_at, is_demo)
  values ('T05 B', 't05.b@example.com', '9876543210', gen_random_uuid(), 'delivered', 'cod', 100000, 100000, '{}'::jsonb, v_b, now() - interval '1 day', true)
  returning id, order_number into v_ob, v_onum_b;
  insert into public.orders (customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_method, subtotal_minor, total_minor, shipping_address, user_id, delivered_at, is_demo)
  values ('T05 A', 't05.a@example.com', '9876543210', gen_random_uuid(), 'delivered', 'cod', 100000, 100000, '{}'::jsonb, v_a, now() - interval '400 days', true)
  returning id into v_oold;
  insert into public.orders (customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_method, subtotal_minor, total_minor, shipping_address, user_id, is_demo)
  values ('T05 A', 't05.a@example.com', '9876543210', gen_random_uuid(), 'shipped', 'cod', 100000, 100000, '{}'::jsonb, v_a, true)
  returning id into v_oship;
  insert into public.orders (customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_method, subtotal_minor, total_minor, shipping_address, user_id, is_demo)
  values ('T05 Guest', 't05.guest@example.com', '9876543210', gen_random_uuid(), 'confirmed', 'cod', 100000, 100000, '{}'::jsonb, null, true)
  returning id, order_number into v_og, v_onum_g;

  insert into public.order_items (order_id, product_id, variant_id, product_name, sku, color, size, unit_price_minor, quantity, line_subtotal_minor, is_demo)
  values (v_oa, v_prod, v_va, 'T05 Tee', 'T05-TEE-A', 'Black', 'A', 50000, 2, 100000, true) returning id into v_ia;
  insert into public.order_items (order_id, product_id, variant_id, product_name, sku, color, size, unit_price_minor, quantity, line_subtotal_minor, is_demo)
  values (v_ob, v_prod, v_va, 'T05 Tee', 'T05-TEE-A', 'Black', 'A', 50000, 2, 100000, true) returning id into v_ib;

  -- =====================================================================
  -- A. RETURN FUNCTION RULES (called as the server would: no browser role)
  -- =====================================================================
  e := pg_temp.t05_err(format($q$select public.create_return_tx(gen_random_uuid(), %L::uuid, %L::uuid, 'wrong_size', null, %L::jsonb)$q$,
                              v_b, v_oa, pg_temp.t05_items(v_ia, 1)::text));
  perform pg_temp.t05_ok(e like '%|NOT_FOUND%', 'A1 a customer cannot return items of ANOTHER customer''s order (NOT_FOUND)', e);

  t := public.create_return_tx(v_key, v_a, v_oa, 'wrong_size', 'Too small', pg_temp.t05_items(v_ia, 1));
  perform pg_temp.t05_ok((t ->> 'created')::boolean and t ->> 'status' = 'submitted', 'A2 the owner can ask to return 1 of 2 items of a delivered order', t::text);
  v_ra := (t ->> 'return_id')::uuid;

  t2 := public.create_return_tx(v_key, v_a, v_oa, 'wrong_size', 'Too small', pg_temp.t05_items(v_ia, 1));
  perform pg_temp.t05_ok(not (t2 ->> 'created')::boolean and (t2 ->> 'return_id')::uuid = v_ra, 'A3 the same idempotency key again returns the SAME request (created = false)', t2::text);
  perform pg_temp.t05_ok((select count(*) from public.return_requests where order_id = v_oa) = 1, 'A4 ... and no second request was stored', null);
  perform pg_temp.t05_ok((select count(*) from public.order_events where order_id = v_oa and event_type = 'return_requested' and visibility = 'customer') = 1,
    'A5 exactly one customer-visible "return_requested" event', null);
  perform pg_temp.t05_ok(exists (select 1 from public.notifications where entity_type = 'return_request' and entity_id = v_ra::text and required_permission = 'returns.view'),
    'A6 staff with returns.view get a notification', null);

  e := pg_temp.t05_err(format($q$select public.create_return_tx(gen_random_uuid(), %L::uuid, %L::uuid, 'wrong_size', null, %L::jsonb)$q$,
                              v_a, v_oa, pg_temp.t05_items(v_ia, 2)::text));
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED: you cannot return more than you bought%', 'A7 1 already requested + 2 more is more than the 2 bought', e);

  e := pg_temp.t05_err(format($q$select public.create_return_tx(gen_random_uuid(), %L::uuid, %L::uuid, 'wrong_size', null, %L::jsonb)$q$,
                              v_a, v_oold, pg_temp.t05_items(v_ia, 1)::text));
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED: the return period%', 'A8 an order delivered 400 days ago is outside the return window', e);

  e := pg_temp.t05_err(format($q$select public.create_return_tx(gen_random_uuid(), %L::uuid, %L::uuid, 'wrong_size', null, %L::jsonb)$q$,
                              v_a, v_oship, pg_temp.t05_items(v_ia, 1)::text));
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED: returns can only be requested after delivery%', 'A9 an order that is not delivered cannot be returned', e);

  e := pg_temp.t05_err(format($q$select public.create_return_tx(gen_random_uuid(), %L::uuid, %L::uuid, 'Bad Reason', null, %L::jsonb)$q$,
                              v_a, v_oa, pg_temp.t05_items(v_ia, 1)::text));
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED%', 'A10 a reason that is not a valid code is refused', e);

  e := pg_temp.t05_err(format($q$select public.create_return_tx(gen_random_uuid(), %L::uuid, %L::uuid, 'misc_other', null, %L::jsonb)$q$,
                              v_a, v_oa, pg_temp.t05_items(v_ia, 1)::text));
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED: this reason is not available%', 'A11 a reason that is not in the settings list is refused', e);

  e := pg_temp.t05_err(format($q$select public.create_return_tx(gen_random_uuid(), %L::uuid, %L::uuid, 'damaged', null, %L::jsonb)$q$,
                              v_b, v_ob, pg_temp.t05_items(v_ia, 1)::text));
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED: an item is not part of this order%', 'A12 an item of ANOTHER order cannot be added to my return', e);

  t := public.create_return_tx(gen_random_uuid(), v_b, v_ob, 'damaged', null, pg_temp.t05_items(v_ib, 1));
  v_rb := (t ->> 'return_id')::uuid;
  perform pg_temp.t05_ok(v_rb is not null, 'A13 customer B can return their own order', t::text);
  select ri.id into v_ria from public.return_items ri where ri.return_request_id = v_ra;
  select ri.id into v_rib from public.return_items ri where ri.return_request_id = v_rb;

  -- Support tickets
  t := public.create_ticket_tx(v_tkey, v_a, 'T05 A', 't05.a@example.com', null, 'T05 subject A', 'order', null, 'T05 message body from customer A', '{}');
  v_ta := (t ->> 'ticket_id')::uuid;
  perform pg_temp.t05_ok((t ->> 'created')::boolean and (t ->> 'ticket_number') ~ '^TK-[0-9]+$', 'A14 a ticket is created with a TK- number', t::text);
  t2 := public.create_ticket_tx(v_tkey, v_a, 'T05 A', 't05.a@example.com', null, 'T05 subject A', 'order', null, 'T05 message body from customer A', '{}');
  perform pg_temp.t05_ok(not (t2 ->> 'created')::boolean and (t2 ->> 'ticket_id')::uuid = v_ta, 'A15 the same key again returns the same ticket', t2::text);
  perform pg_temp.t05_ok((select count(*) from public.support_messages where request_id = v_ta) = 1, 'A16 ... and only one first message exists', null);

  t := public.create_ticket_tx(gen_random_uuid(), v_b, 'T05 B', 't05.b@example.com', null, 'T05 subject B', 'general', null, 'T05 message body from customer B', '{}');
  v_tb := (t ->> 'ticket_id')::uuid;

  e := pg_temp.t05_err(format($q$select public.reply_ticket_tx(%L::uuid, %L::uuid, 'T05 hijack reply', '{}')$q$, v_ta, v_b));
  perform pg_temp.t05_ok(e like '%|NOT_FOUND%', 'A17 customer B cannot reply on customer A''s ticket (NOT_FOUND)', e);
  t := public.reply_ticket_tx(v_ta, v_a, 'T05 my own reply', '{}');
  perform pg_temp.t05_ok(t ->> 'status' = 'pending_staff' and (select count(*) from public.support_messages where request_id = v_ta and author_type = 'customer') = 2,
    'A18 the owner can reply, the ticket waits for staff', t::text);

  insert into public.support_messages (request_id, author_type, author_id, body, is_internal)
  values (v_ta, 'staff', null, 'T05 internal staff note', true);

  update public.support_requests set status = 'closed' where id = v_ta;
  e := pg_temp.t05_err(format($q$select public.reply_ticket_tx(%L::uuid, %L::uuid, 'T05 reply after closing', '{}')$q$, v_ta, v_a));
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED: this request is closed%', 'A19 a closed ticket cannot be replied to', e);

  t := public.create_ticket_tx(gen_random_uuid(), null, 'T05 Guest', 't05.guest@example.com', null, 'T05 guest subject', 'order', v_onum_a, 'T05 guest asks about A''s order', '{}');
  v_tg := (t ->> 'ticket_id')::uuid;
  perform pg_temp.t05_ok((select order_id is null from public.support_requests where id = v_tg), 'A20 a guest naming SOMEONE ELSE''S order number gets no order link', null);
  t := public.create_ticket_tx(gen_random_uuid(), null, 'T05 Guest', 't05.guest@example.com', null, 'T05 guest subject 2', 'order', v_onum_g, 'T05 guest asks about own order', '{}');
  v_tg2 := (t ->> 'ticket_id')::uuid;
  perform pg_temp.t05_ok((select order_id = v_og from public.support_requests where id = v_tg2), 'A21 a guest whose email matches the order gets the link', null);
  t := public.create_ticket_tx(gen_random_uuid(), v_a, 'T05 A', 't05.a@example.com', null, 'T05 subject 3', 'order', v_onum_b, 'T05 A names B''s order number', '{}');
  v_tx := (t ->> 'ticket_id')::uuid;
  perform pg_temp.t05_ok((select order_id is null from public.support_requests where id = v_tx), 'A22 a signed-in customer naming ANOTHER customer''s order gets no link', null);
  e := pg_temp.t05_err($q$select public.create_ticket_tx(gen_random_uuid(), null, 'T05', 't05@example.com', null, 'subject', 'banana', null, 'T05 message body long enough', '{}')$q$);
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED%', 'A23 an unknown category is refused', e);

  insert into public.account_deletion_requests (user_id, reason, is_demo) values (v_b, 'T05 deletion', true);

  -- =====================================================================
  -- B. WHAT THE BROWSER ROLES CAN SEE AND DO (customer A, then a visitor)
  -- =====================================================================
  v_probes := jsonb_build_array(
    jsonb_build_object('k', 'orders_own',        'q', format('select count(*) from public.orders where id = %L', v_oa)),
    jsonb_build_object('k', 'orders_other',      'q', format('select count(*) from public.orders where id = %L', v_ob)),
    jsonb_build_object('k', 'items_other',       'q', format('select count(*) from public.order_items where order_id = %L', v_ob)),
    jsonb_build_object('k', 'events_other',      'q', format('select count(*) from public.order_events where order_id = %L', v_ob)),
    jsonb_build_object('k', 'returns_other',     'q', format('select count(*) from public.return_requests where id = %L', v_rb)),
    jsonb_build_object('k', 'returnitems_other', 'q', format('select count(*) from public.return_items where return_request_id = %L', v_rb)),
    jsonb_build_object('k', 'support_own',       'q', format('select count(*) from public.support_requests where id = %L', v_ta)),
    jsonb_build_object('k', 'support_other',     'q', format('select count(*) from public.support_requests where id = %L', v_tb)),
    jsonb_build_object('k', 'support_guest',     'q', format('select count(*) from public.support_requests where id = %L', v_tg)),
    jsonb_build_object('k', 'msg_own_public',    'q', format('select count(*) from public.support_messages where request_id = %L and is_internal = false', v_ta)),
    jsonb_build_object('k', 'msg_internal',      'q', format('select count(*) from public.support_messages where request_id = %L and is_internal = true', v_ta)),
    jsonb_build_object('k', 'msg_other',         'q', format('select count(*) from public.support_messages where request_id = %L', v_tb)),
    jsonb_build_object('k', 'movements',         'q', format('select count(*) from public.inventory_movements where variant_id = %L', v_va)),
    jsonb_build_object('k', 'reservations',      'q', format('select count(*) from public.stock_reservations where variant_id = %L', v_va)),
    jsonb_build_object('k', 'deletion_other',    'q', format('select count(*) from public.account_deletion_requests where user_id = %L', v_b)),
    jsonb_build_object('k', 'notifications',     'q', 'select count(*) from public.notifications')
  );

  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_a::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  set local role authenticated;
  for rec in select p ->> 'k' as k, p ->> 'q' as q from jsonb_array_elements(v_probes) p loop
    begin
      execute rec.q into n;
    exception when insufficient_privilege then
      n := 0;   -- "permission denied" also means the customer cannot see it
    end;
    v_res := v_res || jsonb_build_object('a_' || rec.k, n);
  end loop;

  -- Writes and server-only functions, tried as customer A. Expected: permission denied (42501) or no row changed.
  v_probes := jsonb_build_array(
    jsonb_build_object('k', 'ins_support', 'q', format($q$insert into public.support_requests (user_id, name, email, subject, idempotency_key) values (%L, 'T05', 't05.a@example.com', 'T05 direct', gen_random_uuid())$q$, v_a)),
    jsonb_build_object('k', 'ins_msg',     'q', format($q$insert into public.support_messages (request_id, author_type, author_id, body) values (%L, 'customer', %L, 'T05 direct write')$q$, v_ta, v_a)),
    jsonb_build_object('k', 'upd_msg',     'q', format($q$update public.support_messages set body = 'T05 changed' where request_id = %L$q$, v_ta)),
    jsonb_build_object('k', 'upd_order',   'q', format($q$update public.orders set order_status = 'cancelled' where id = %L$q$, v_oa)),
    jsonb_build_object('k', 'upd_return',  'q', format($q$update public.return_requests set status = 'approved' where id = %L$q$, v_ra)),
    jsonb_build_object('k', 'upd_inv',     'q', format($q$update public.inventory set on_hand = 9999 where variant_id = %L$q$, v_va)),
    jsonb_build_object('k', 'ins_mov',     'q', format($q$insert into public.inventory_movements (variant_id, delta, reason) values (%L, 5, 'adjustment')$q$, v_va))
  );
  for rec in select p ->> 'k' as k, p ->> 'q' as q from jsonb_array_elements(v_probes) p loop
    begin
      execute rec.q;
      get diagnostics n = row_count;
      v_res := v_res || jsonb_build_object('w_' || rec.k, 'rows:' || n);
    exception when others then
      v_res := v_res || jsonb_build_object('w_' || rec.k, sqlstate);
    end;
  end loop;

  v_probes := jsonb_build_array(
    jsonb_build_object('k', 'transition', 'q', format($q$select public.transition_order(%L, 'cancelled', 'T05', %L, 'customer')$q$, v_oa, v_a)),
    jsonb_build_object('k', 'restock',    'q', format($q$select public.return_restock(%L, %L)$q$, v_ria, v_a)),
    jsonb_build_object('k', 'create_ret', 'q', format($q$select public.create_return_tx(gen_random_uuid(), %L, %L, 'wrong_size', null, '[]'::jsonb)$q$, v_a, v_oa)),
    jsonb_build_object('k', 'create_tkt', 'q', format($q$select public.create_ticket_tx(gen_random_uuid(), %L, 'x', 'x@example.com', null, 's', 'general', null, 'T05 direct message', '{}')$q$, v_a)),
    jsonb_build_object('k', 'reply_tkt',  'q', format($q$select public.reply_ticket_tx(%L, %L, 'T05 direct reply', '{}')$q$, v_ta, v_a)),
    jsonb_build_object('k', 'invoice',    'q', format($q$select public.assign_invoice_number(%L)$q$, v_oa))
  );
  for rec in select p ->> 'k' as k, p ->> 'q' as q from jsonb_array_elements(v_probes) p loop
    begin
      execute rec.q;
      v_res := v_res || jsonb_build_object('f_' || rec.k, 'ran');
    exception when others then
      v_res := v_res || jsonb_build_object('f_' || rec.k, sqlstate);
    end;
  end loop;
  reset role;

  -- Visitor (not signed in)
  v_probes := jsonb_build_array(
    jsonb_build_object('k', 'orders',   'q', format('select count(*) from public.orders where id = %L', v_oa)),
    jsonb_build_object('k', 'items',    'q', format('select count(*) from public.order_items where order_id = %L', v_oa)),
    jsonb_build_object('k', 'returns',  'q', format('select count(*) from public.return_requests where id = %L', v_ra)),
    jsonb_build_object('k', 'support',  'q', format('select count(*) from public.support_requests where id = %L', v_ta)),
    jsonb_build_object('k', 'messages', 'q', format('select count(*) from public.support_messages where request_id = %L', v_ta))
  );
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  for rec in select p ->> 'k' as k, p ->> 'q' as q from jsonb_array_elements(v_probes) p loop
    begin
      execute rec.q into n;
    exception when insufficient_privilege then
      n := 0;
    end;
    v_res := v_res || jsonb_build_object('anon_' || rec.k, n);
  end loop;
  reset role;

  -- Customer A sees their own rows ...
  perform pg_temp.t05_ok((v_res ->> 'a_orders_own')::int = 1, 'B1 customer A can read their own order', v_res ->> 'a_orders_own');
  perform pg_temp.t05_ok((v_res ->> 'a_support_own')::int = 1, 'B2 ... and their own support request', v_res ->> 'a_support_own');
  perform pg_temp.t05_ok((v_res ->> 'a_msg_own_public')::int >= 2, 'B3 ... and the public messages on it', v_res ->> 'a_msg_own_public');
  -- ... and nothing of anyone else's
  perform pg_temp.t05_ok((v_res ->> 'a_orders_other')::int = 0, 'B4 customer A cannot read customer B''s order', v_res ->> 'a_orders_other');
  perform pg_temp.t05_ok((v_res ->> 'a_items_other')::int = 0, 'B5 ... nor B''s order items', v_res ->> 'a_items_other');
  perform pg_temp.t05_ok((v_res ->> 'a_events_other')::int = 0, 'B6 ... nor B''s order events', v_res ->> 'a_events_other');
  perform pg_temp.t05_ok((v_res ->> 'a_returns_other')::int = 0, 'B7 ... nor B''s return request', v_res ->> 'a_returns_other');
  perform pg_temp.t05_ok((v_res ->> 'a_returnitems_other')::int = 0, 'B8 ... nor B''s return items', v_res ->> 'a_returnitems_other');
  perform pg_temp.t05_ok((v_res ->> 'a_support_other')::int = 0, 'B9 ... nor B''s support request', v_res ->> 'a_support_other');
  perform pg_temp.t05_ok((v_res ->> 'a_support_guest')::int = 0, 'B10 ... nor a guest''s support request', v_res ->> 'a_support_guest');
  perform pg_temp.t05_ok((v_res ->> 'a_msg_other')::int = 0, 'B11 ... nor messages of B''s ticket', v_res ->> 'a_msg_other');
  perform pg_temp.t05_ok((v_res ->> 'a_msg_internal')::int = 0, 'B12 internal staff notes are NEVER visible to the customer, even on their own ticket', v_res ->> 'a_msg_internal');
  perform pg_temp.t05_ok((v_res ->> 'a_movements')::int = 0, 'B13 the stock ledger is not readable by customers', v_res ->> 'a_movements');
  perform pg_temp.t05_ok((v_res ->> 'a_reservations')::int = 0, 'B14 stock reservations are not readable by customers', v_res ->> 'a_reservations');
  perform pg_temp.t05_ok((v_res ->> 'a_deletion_other')::int = 0, 'B15 another person''s account deletion request is not readable', v_res ->> 'a_deletion_other');
  perform pg_temp.t05_ok((v_res ->> 'a_notifications')::int = 0, 'B16 admin notifications are not readable by customers', v_res ->> 'a_notifications');

  -- Writes refused
  perform pg_temp.t05_ok(v_res ->> 'w_ins_support' = '42501', 'B17 a customer cannot insert a support request directly', v_res ->> 'w_ins_support');
  perform pg_temp.t05_ok(v_res ->> 'w_ins_msg' = '42501', 'B18 ... nor a support message', v_res ->> 'w_ins_msg');
  perform pg_temp.t05_ok(v_res ->> 'w_upd_msg' in ('42501', 'rows:0'), 'B19 ... nor change a support message', v_res ->> 'w_upd_msg');
  perform pg_temp.t05_ok(v_res ->> 'w_upd_order' in ('42501', 'rows:0'), 'B20 ... nor change an order (status)', v_res ->> 'w_upd_order');
  perform pg_temp.t05_ok(v_res ->> 'w_upd_return' in ('42501', 'rows:0'), 'B21 ... nor change a return request (status)', v_res ->> 'w_upd_return');
  perform pg_temp.t05_ok(v_res ->> 'w_upd_inv' in ('42501', 'rows:0'), 'B22 ... nor change stock', v_res ->> 'w_upd_inv');
  perform pg_temp.t05_ok(v_res ->> 'w_ins_mov' = '42501', 'B23 ... nor write the stock ledger', v_res ->> 'w_ins_mov');
  -- Server-only functions refused
  perform pg_temp.t05_ok(v_res ->> 'f_transition' = '42501', 'B24 a customer cannot call transition_order directly (must go through cancel-order)', v_res ->> 'f_transition');
  perform pg_temp.t05_ok(v_res ->> 'f_restock' = '42501', 'B25 ... nor return_restock', v_res ->> 'f_restock');
  perform pg_temp.t05_ok(v_res ->> 'f_create_ret' = '42501', 'B26 ... nor create_return_tx', v_res ->> 'f_create_ret');
  perform pg_temp.t05_ok(v_res ->> 'f_create_tkt' = '42501', 'B27 ... nor create_ticket_tx', v_res ->> 'f_create_tkt');
  perform pg_temp.t05_ok(v_res ->> 'f_reply_tkt' = '42501', 'B28 ... nor reply_ticket_tx', v_res ->> 'f_reply_tkt');
  perform pg_temp.t05_ok(v_res ->> 'f_invoice' = '42501', 'B29 ... nor assign_invoice_number', v_res ->> 'f_invoice');
  -- And the refused writes really changed nothing
  perform pg_temp.t05_ok((select order_status from public.orders where id = v_oa) = 'delivered', 'B30 order A is still delivered', null);
  perform pg_temp.t05_ok((select status from public.return_requests where id = v_ra) = 'submitted', 'B31 return A is still submitted', null);
  perform pg_temp.t05_ok((select on_hand from public.inventory where variant_id = v_va) = 50, 'B32 stock is still 50', null);
  perform pg_temp.t05_ok(not exists (select 1 from public.support_messages where body in ('T05 changed', 'T05 direct write', 'T05 direct reply', 'T05 direct message')),
    'B33 no direct support message got in', null);
  -- Visitor
  perform pg_temp.t05_ok((v_res ->> 'anon_orders')::int = 0, 'B34 a visitor sees no orders', v_res ->> 'anon_orders');
  perform pg_temp.t05_ok((v_res ->> 'anon_items')::int = 0, 'B35 ... no order items', v_res ->> 'anon_items');
  perform pg_temp.t05_ok((v_res ->> 'anon_returns')::int = 0, 'B36 ... no return requests', v_res ->> 'anon_returns');
  perform pg_temp.t05_ok((v_res ->> 'anon_support')::int = 0, 'B37 ... no support requests', v_res ->> 'anon_support');
  perform pg_temp.t05_ok((v_res ->> 'anon_messages')::int = 0, 'B38 ... no support messages', v_res ->> 'anon_messages');

  -- =====================================================================
  -- C. RESTOCK: credited once, never twice
  -- =====================================================================
  e := pg_temp.t05_err(format($q$select public.return_restock(%L::uuid, null)$q$, v_ria));
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED: the item has not been marked as received%', 'C1 an item that was not received cannot be restocked', e);

  update public.return_items set received_at = now(), item_condition = 'good' where id = v_ria;
  select on_hand into v_before from public.inventory where variant_id = v_va;
  t := public.return_restock(v_ria, null);
  perform pg_temp.t05_ok((t ->> 'restocked')::boolean and (select on_hand from public.inventory where variant_id = v_va) = v_before + 1,
    'C2 a received item in good condition is credited back (+1 on hand)', t::text);
  perform pg_temp.t05_ok((select restocked_at is not null from public.return_items where id = v_ria), 'C3 restocked_at is set', null);

  t := public.return_restock(v_ria, null);
  perform pg_temp.t05_ok(not (t ->> 'restocked')::boolean and (t ->> 'already')::boolean and (select on_hand from public.inventory where variant_id = v_va) = v_before + 1,
    'C4 restocking the SAME item a second time changes nothing', t::text);
  perform pg_temp.t05_ok((select count(*) from public.inventory_movements where reason = 'return_restock' and reference_id = v_ria) = 1,
    'C5 exactly one "return_restock" ledger row for that item', null);

  e := pg_temp.t05_err(format($q$insert into public.inventory_movements (variant_id, delta, reason, reference_type, reference_id) values (%L::uuid, 1, 'return_restock', 'return_item', %L::uuid)$q$, v_va, v_ria));
  perform pg_temp.t05_ok(e like '23505|%', 'C6 the database itself refuses a second ledger row for the same return item (23505)', e);

  update public.return_items set received_at = now(), item_condition = 'damaged' where id = v_rib;
  e := pg_temp.t05_err(format($q$select public.return_restock(%L::uuid, null)$q$, v_rib));
  perform pg_temp.t05_ok(e like '%|VALIDATION_FAILED: this item is not in a condition to be restocked%', 'C7 a damaged item is not put back in stock', e);
  perform pg_temp.t05_ok((select on_hand from public.inventory where variant_id = v_va) = v_before + 1 and (select restocked_at is null from public.return_items where id = v_rib),
    'C8 ... and stock and restocked_at are unchanged', null);

  e := pg_temp.t05_err($q$select public.return_restock(gen_random_uuid(), null)$q$);
  perform pg_temp.t05_ok(e like '%|NOT_FOUND%', 'C9 an unknown return item => NOT_FOUND', e);

  -- =====================================================================
  -- DONE: end on purpose with an error so that every test row is undone
  -- =====================================================================
  raise exception 'ALL % CHECKS PASSED. This red error is on purpose: it undoes the test data.', current_setting('t05.n')::int;
end
$t05$;

-- END OF FILE
