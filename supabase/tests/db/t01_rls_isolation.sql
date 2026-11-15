-- Smart Fashion | Phase 1 step 6 | 008 database test t01: who can see and change what (row security, column limits, server-only functions)
-- WHAT IT PROVES: a customer cannot read or change another customer's profile, address, cart, wishlist or order; visitors and customers cannot
-- reach staff-only tables, stock numbers, coupon codes, payments or private settings; drafts stay hidden; staff see only what their role allows;
-- a staff login without the second step (aal1) and a disabled staff login see nothing; the money and stock functions refuse visitors and customers.
-- It acts as each person by switching the database role inside the script (the same rules the website's browser code runs under).
-- NEEDS: migrations 1-30 and demo seed 001 to 005 already applied. Uses 4 temporary test users and 2 test orders; everything is rolled back.
-- HOW TO USE: Supabase > SQL Editor > New query > paste this whole file > Run (DEVELOPMENT project only).
-- EXPECTED RESULT: a RED error that starts with "ALL <n> CHECKS PASSED". That error is on purpose: it undoes every test row.
-- If the message starts with "FAILED", copy the WHOLE message to Claude and do not edit the SQL. "FAILED (test problem ...)" means the test script
-- itself hit an unexpected error: copy that too.
-- Reading the numbers inside the script: -1 = the database refused outright (no permission), 0 = allowed to ask but sees/changes nothing. Both are "protected".

create or replace function pg_temp.sf_ok(p_ok boolean, p_label text)
returns integer language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_label; end if;
  return 1;
end $$;

-- Runs one statement as a given person and returns: rows seen/changed, or -1 if the database refused with "permission denied".
-- p_uid null = a visitor who is not signed in. p_role is 'anon' or 'authenticated'. p_aal is the sign-in strength ('aal2' = password + authenticator app).
create or replace function pg_temp.sf_run(p_uid uuid, p_role text, p_aal text, p_sql text, p_dml boolean default false)
returns bigint language plpgsql as $$
declare v bigint; v_claims text;
begin
  -- a visitor gets {"role":"anon"}, exactly what the website's API layer sends (an EMPTY value would make quote_cart treat us as the trusted database owner)
  v_claims := case when p_uid is null then json_build_object('role', p_role)::text
                   else json_build_object('sub', p_uid, 'role', p_role, 'aal', coalesce(p_aal, 'aal1'))::text end;
  perform set_config('request.jwt.claims', v_claims, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  execute format('set local role %I', p_role);
  begin
    if p_dml then
      execute p_sql;
      get diagnostics v = row_count;
    else
      execute p_sql into v;
    end if;
  exception
    when insufficient_privilege then v := -1;
    when others then
      reset role;
      raise exception 'FAILED (test problem, not necessarily a security hole): % | statement: %', sqlerrm, p_sql;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v;
end $$;

do $$
declare
  n   integer := 0;
  UA  uuid := gen_random_uuid();   -- customer A
  UB  uuid := gen_random_uuid();   -- customer B
  US1 uuid := gen_random_uuid();   -- staff: order manager
  US2 uuid := gen_random_uuid();   -- staff: product manager
  v_var  uuid;
  adr_a uuid; adr_b uuid;
  oa uuid; ob uuid;
  r jsonb;
  cust_a jsonb; cust_b jsonb;
  adr jsonb := '{"full_name":"Test Person","phone":"9999999999","line1":"1 Test Road","city":"Khanna","state":"Punjab","pincode":"141401"}';
  items jsonb;
  v bigint;
  s text;
begin
  -- ===================== test data (as the database owner) =====================
  begin
    insert into auth.users (id, email) values
      (UA,  'a-'   || UA  || '@example.invalid'), (UB,  'b-'   || UB  || '@example.invalid'),
      (US1, 's1-'  || US1 || '@example.invalid'), (US2, 's2-'  || US2 || '@example.invalid');
  exception when others then
    raise exception 'FAILED (test problem): could not create test users: %', sqlerrm;
  end;
  n := n + pg_temp.sf_ok((select count(*) from public.profiles where id in (UA, UB, US1, US2)) = 4, 'sign-up gave every test user a profile');

  select v2.id into v_var from public.product_variants v2 join public.products p on p.id = v2.product_id join public.inventory i on i.variant_id = v2.id
   where p.slug = 'demo-cotton-crew-tee' and i.on_hand - i.reserved >= 3 order by v2.sku limit 1;
  if v_var is null then raise exception 'FAILED (test problem): demo seed is missing or has no tee in stock. Run demo files 001 to 005 first.'; end if;

  insert into public.staff_members (user_id, role_id, display_name) select US1, id, 'T01 order manager'   from public.roles where key = 'order_manager';
  insert into public.staff_members (user_id, role_id, display_name) select US2, id, 'T01 product manager' from public.roles where key = 'product_manager';

  insert into public.addresses (user_id, full_name, phone, line1, city, state, pincode) values (UA, 'Customer A', '9999999991', '1 A Road', 'Khanna', 'Punjab', '141401') returning id into adr_a;
  insert into public.addresses (user_id, full_name, phone, line1, city, state, pincode) values (UB, 'Customer B', '9999999992', '2 B Road', 'Khanna', 'Punjab', '141401') returning id into adr_b;
  insert into public.wishlists (user_id) values (UA), (UB);
  insert into public.carts (user_id) values (UA), (UB);

  items := jsonb_build_array(jsonb_build_object('variant_id', v_var, 'quantity', 1));
  cust_a := jsonb_build_object('name', 'Customer A', 'email', 'a-' || UA || '@example.invalid', 'phone', '9999999991');
  cust_b := jsonb_build_object('name', 'Customer B', 'email', 'b-' || UB || '@example.invalid', 'phone', '9999999992');
  r := public.create_order_tx(gen_random_uuid(), items, cust_a, adr, null, null, 'standard', 'cod', UA);  oa := (r ->> 'order_id')::uuid;
  r := public.create_order_tx(gen_random_uuid(), items, cust_b, adr, null, null, 'standard', 'cod', UB);  ob := (r ->> 'order_id')::uuid;

  -- catalog rows that must stay hidden from the public, plus one that must be visible (so "hide everything" cannot pass by accident)
  insert into public.products (slug, name, status, base_price_minor, tax_class_id, is_demo) values
    ('t01-live',     'T01 live',     'published', 100000, 'de000000-0000-4000-8000-000000000001', true),
    ('t01-draft',    'T01 draft',    'draft',     100000, null,                                   true),
    ('t01-archived', 'T01 archived', 'archived',  100000, null,                                   true);
  insert into public.products (slug, name, status, base_price_minor, tax_class_id, deleted_at, is_demo)
    values ('t01-deleted', 'T01 deleted', 'published', 100000, 'de000000-0000-4000-8000-000000000001', now(), true);

  -- ===================== positive controls: people CAN see their own things =====================
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(id) from public.profiles') = 1, 'A sees own profile');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(id) from public.addresses') = 1, 'A sees own address');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(id) from public.orders') = 1, 'A sees own order');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(*) from public.order_items') >= 1, 'A sees own order items');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(id) from public.wishlists') = 1, 'A sees own wishlist');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(id) from public.carts') = 1, 'A sees own cart');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(*) from public.order_events where visibility = ''customer''') >= 1, 'A sees the customer-visible history of own order');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('update public.profiles set full_name = ''Renamed A'' where id = %L', UA), true) = 1, 'A can edit own name');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(id) from public.products where slug = ''t01-live''') = 1, 'A sees a published product');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null, 'select count(id) from public.products where slug like ''demo-%''') = 7, 'visitor sees the 7 published demo products');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null, 'select count(id) from public.products where slug = ''t01-live''') = 1, 'visitor sees a published product');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null, 'select count(id) from public.articles where slug like ''demo-%''') = 3, 'visitor sees the 3 published demo articles');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null, 'select count(*) from public.settings_public') >= 2, 'visitor can read public settings');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null, format('select public.quote_cart(%L::jsonb, null, ''141401'')', items), true) = 1, 'visitor can ask quote_cart for a price');

  -- ===================== customer A cannot reach customer B =====================
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select count(id) from public.profiles where id = %L', UB)) = 0, 'A cannot see B''s profile');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select count(id) from public.addresses where id = %L', adr_b)) = 0, 'A cannot see B''s address');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select count(id) from public.orders where id = %L', ob)) = 0, 'A cannot see B''s order');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select count(*) from public.order_items where order_id = %L', ob)) = 0, 'A cannot see B''s order items');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select count(*) from public.order_events where order_id = %L', ob)) = 0, 'A cannot see B''s order history');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select count(id) from public.carts where user_id = %L', UB)) = 0, 'A cannot see B''s cart');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select count(id) from public.wishlists where user_id = %L', UB)) = 0, 'A cannot see B''s wishlist');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('update public.addresses set city = ''Hacked'' where id = %L', adr_b), true) <= 0, 'A cannot change B''s address');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('delete from public.addresses where id = %L', adr_b), true) <= 0, 'A cannot delete B''s address');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('update public.profiles set full_name = ''Hacked'' where id = %L', UB), true) <= 0, 'A cannot rename B');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null,
        format('insert into public.addresses (user_id, full_name, phone, line1, city, state, pincode) values (%L, ''X'', ''9999999999'', ''x'', ''x'', ''x'', ''141401'')', UB), true) <= 0,
        'A cannot add an address to B''s account');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null,
        format('insert into public.cart_items (cart_id, variant_id, quantity) select id, %L, 1 from public.carts where user_id = %L', v_var, UB), true) <= 0,
        'A cannot put items in B''s cart');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UB, 'authenticated', null, format('select count(id) from public.orders where id = %L', oa)) = 0, 'B cannot see A''s order');

  -- ===================== customers cannot change what only the server may change =====================
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('update public.orders set total_minor = 1 where id = %L', oa), true) <= 0, 'A cannot change the total of own order');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('update public.orders set order_status = ''delivered'' where id = %L', oa), true) <= 0, 'A cannot move own order to delivered');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('update public.order_items set unit_price_minor = 1 where order_id = %L', oa), true) <= 0, 'A cannot change own item prices');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('delete from public.orders where id = %L', oa), true) <= 0, 'A cannot delete own order');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(guest_access_token_hash) from public.orders') = -1, 'the guest access token column is closed to browsers');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('update public.profiles set is_demo = true where id = %L', UA), true) = -1, 'A cannot edit protected profile columns');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('insert into public.staff_members (user_id, role_id) select %L, id from public.roles where key = ''owner''', UA), true) <= 0, 'A cannot make themselves staff');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select public.transition_order(%L::uuid, ''cancelled'', ''x'')', oa), true) = -1, 'customers cannot call transition_order');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select public.reserve_stock(%L::uuid)', oa), true) = -1, 'customers cannot call reserve_stock');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, format('select public.convert_stock(%L::uuid)', oa), true) = -1, 'customers cannot call convert_stock');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null, format('select public.release_stock(%L::uuid)', oa), true) = -1, 'visitors cannot call release_stock');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null,
        format('select public.create_order_tx(gen_random_uuid(), %L::jsonb, %L::jsonb, %L::jsonb, null, null, ''standard'', ''cod'')', items, cust_a, adr), true) = -1,
        'visitors cannot call create_order_tx');

  -- ===================== staff-only data is closed to customers and visitors =====================
  foreach s in array array[
    'public.payments', 'public.payment_events', 'public.refunds', 'public.inventory', 'public.inventory_movements', 'public.stock_reservations',
    'public.settings_private', 'public.rate_limits', 'public.email_outbox', 'public.audit_log', 'public.coupons', 'public.serviceable_pincodes',
    'public.staff_members', 'public.role_permissions', 'public.coupon_redemptions'] loop
    n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(*) from ' || s) <= 0, 'customer sees nothing in ' || s);
    n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null, 'select count(*) from ' || s) <= 0, 'visitor sees nothing in ' || s);
  end loop;
  foreach s in array array['public.profiles', 'public.addresses', 'public.orders', 'public.order_items', 'public.carts', 'public.wishlists'] loop
    n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null, 'select count(*) from ' || s) <= 0, 'visitor sees nothing in ' || s);
  end loop;
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'select count(*) from public.order_events where visibility <> ''customer''') = 0, 'customer never sees staff-only order notes');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(null, 'anon', null, 'insert into public.products (slug, name, base_price_minor) values (''t01-evil'', ''x'', 1)', true) <= 0, 'visitor cannot create a product');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'insert into public.coupons (code, discount_type, discount_value) values (''T01EVIL'', ''percent'', 100)', true) <= 0, 'customer cannot create a coupon');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(UA, 'authenticated', null, 'update public.settings_public set value = ''0''::jsonb where key = ''cod_charge_minor''', true) <= 0, 'customer cannot change a setting');

  -- ===================== hidden catalog and content stays hidden =====================
  foreach s in array array['null/anon', 'a/authenticated'] loop
    v := pg_temp.sf_run(case when split_part(s, '/', 1) = 'a' then UA end, split_part(s, '/', 2), null, 'select count(id) from public.products where slug in (''t01-draft'', ''t01-archived'', ''t01-deleted'')');
    n := n + pg_temp.sf_ok(v = 0, split_part(s, '/', 2) || ' cannot see draft, archived or deleted products');
    v := pg_temp.sf_run(case when split_part(s, '/', 1) = 'a' then UA end, split_part(s, '/', 2), null, 'select count(id) from public.articles where slug = ''demo-draft-article''');
    n := n + pg_temp.sf_ok(v = 0, split_part(s, '/', 2) || ' cannot see a draft article');
  end loop;

  -- ===================== staff see only what their role allows =====================
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal2', format('select count(id) from public.orders where id in (%L, %L)', oa, ob)) = 2, 'order manager (aal2) sees both test orders');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal2', format('select count(*) from public.payments where order_id in (%L, %L)', oa, ob)) >= 2, 'order manager (aal2) sees their payments');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal2', format('select count(id) from public.profiles where id in (%L, %L)', UA, UB)) = 2, 'order manager (aal2) sees customer profiles');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal2', 'select count(*) from public.audit_log') <= 0, 'order manager cannot read the audit log');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal2', 'select count(*) from public.settings_private') <= 0, 'order manager cannot read private settings');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal2', 'select count(*) from public.coupons') <= 0, 'order manager cannot read coupons');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal2', 'select count(id) from public.products where slug = ''t01-draft''') = 0, 'order manager cannot see draft products');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal1', format('select count(id) from public.orders where id in (%L, %L)', oa, ob)) = 0, 'staff with password only (aal1) sees no orders');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal1', format('select count(id) from public.profiles where id in (%L, %L)', UA, UB)) = 0, 'staff with password only (aal1) sees no customers');

  n := n + pg_temp.sf_ok(pg_temp.sf_run(US2, 'authenticated', 'aal2', 'select count(id) from public.products where slug = ''t01-draft''') = 1, 'product manager sees draft products');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US2, 'authenticated', 'aal2', 'select count(*) from public.inventory') >= 1, 'product manager sees stock');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US2, 'authenticated', 'aal2', 'select count(*) from public.coupons where is_demo') >= 7, 'product manager sees coupons');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US2, 'authenticated', 'aal2', format('select count(id) from public.orders where id in (%L, %L)', oa, ob)) = 0, 'product manager sees no orders');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US2, 'authenticated', 'aal2', 'select count(*) from public.payments') <= 0, 'product manager sees no payments');
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US2, 'authenticated', 'aal2', format('select count(id) from public.profiles where id in (%L, %L)', UA, UB)) = 0, 'product manager sees no customers');

  -- a disabled staff login loses access straight away
  update public.staff_members set is_active = false, disabled_at = now() where user_id = US1;
  n := n + pg_temp.sf_ok(pg_temp.sf_run(US1, 'authenticated', 'aal2', format('select count(id) from public.orders where id in (%L, %L)', oa, ob)) = 0, 'disabled staff (even with aal2) sees no orders');

  -- ===================== nothing above changed B's data =====================
  n := n + pg_temp.sf_ok((select city from public.addresses where id = adr_b) = 'Khanna', 'B''s address is unchanged');
  n := n + pg_temp.sf_ok((select full_name from public.profiles where id = UB) is distinct from 'Hacked', 'B''s profile name is unchanged');
  n := n + pg_temp.sf_ok((select total_minor from public.orders where id = oa) > 1 and (select order_status from public.orders where id = oa) <> 'delivered', 'A''s order total and status are unchanged');

  raise exception 'ALL % CHECKS PASSED (everything was rolled back on purpose).', n;
end $$;

-- END OF FILE
