-- @path: supabase/tests/db/t06_admin_access.sql
-- Smart Fashion | Phase 7 | t06 admin access (PLAN_P7 028)
-- Proves: a signed-in person who is NOT staff cannot read admin data or call the dashboard functions; a staff member
-- without the second factor (aal1) or who is disabled gets nothing; each role sees only the modules it has permission for;
-- anon cannot call the functions at all; demo rows stay out unless asked for.
-- HOW TO RUN: Supabase SQL Editor (development project), paste everything, Run.
-- EXPECT a red error that starts with "ALL 33 CHECKS PASSED". That error is on purpose: it undoes every test row.
-- If it starts with "FAILED", copy the WHOLE message to Claude and do not edit the SQL.

create or replace function pg_temp.as_user(p_user uuid, p_aal text)
returns void
language plpgsql
as $fn$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user::text, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  execute 'set local role authenticated';
end;
$fn$;

do $t$
declare
  n          integer := 0;
  failed     text := '';
  d          date := (now() at time zone 'Asia/Kolkata')::date;
  u_owner    uuid := gen_random_uuid();
  u_analyst  uuid := gen_random_uuid();
  u_support  uuid := gen_random_uuid();
  u_off      uuid := gen_random_uuid();
  u_cust     uuid := gen_random_uuid();
  who_cust   jsonb; who_owner jsonb; who_aal1 jsonb;
  sum_owner_nodemo jsonb; sum_owner_demo jsonb; sum_analyst jsonb;
  att_owner  jsonb; att_analyst jsonb; att_support jsonb;
  orders_cust integer; orders_analyst integer; orders_support integer;
  d_cust_sum boolean := false; d_cust_att boolean := false; d_aal1_sum boolean := false; d_aal1_att boolean := false;
  d_off_sum boolean := false; d_support_sum boolean := false; d_anon_sum boolean := false; d_anon_att boolean := false;
  d_range boolean := false; d_private boolean := false;
begin
  -- test people (rolled back at the end)
  insert into auth.users (id, aud, role, email, created_at, updated_at)
  select u, 'authenticated', 'authenticated', 'p7-t06-' || u::text || '@example.test', now(), now()
  from unnest(array[u_owner, u_analyst, u_support, u_off, u_cust]) as u;

  insert into public.staff_members (user_id, role_id, display_name, is_active, disabled_at)
  select u_owner,   (select id from public.roles where key = 'owner'),         'T06 Owner',   true,  null::timestamptz
  union all select u_analyst, (select id from public.roles where key = 'analyst'),       'T06 Analyst', true,  null::timestamptz
  union all select u_support, (select id from public.roles where key = 'support_agent'), 'T06 Support', true,  null::timestamptz
  union all select u_off,     (select id from public.roles where key = 'analyst'),       'T06 Off',     false, now();

  -- one demo order that counts as a sale today
  insert into public.orders (order_number, customer_name, contact_email, contact_phone, idempotency_key, order_status,
                             payment_method, subtotal_minor, total_minor, shipping_address, is_demo)
  values ('T06-0001', 'T06 Customer', 't06@example.test', '+911234567890', gen_random_uuid(), 'confirmed',
          'cod', 10000, 10000, '{"line1":"x"}'::jsonb, true);

  -- a customer (signed in with a verified factor) is not staff
  reset role; perform pg_temp.as_user(u_cust, 'aal2');
  who_cust := public.admin_whoami();
  select count(*) into orders_cust from public.orders;
  begin perform public.admin_dashboard_summary(d, d); exception when others then d_cust_sum := (sqlstate = '42501'); end;
  begin perform public.admin_dashboard_attention(); exception when others then d_cust_att := (sqlstate = '42501'); end;
  begin perform 1 from public.settings_private limit 1; exception when others then d_private := (sqlstate = '42501'); end;

  -- staff without the second factor
  reset role; perform pg_temp.as_user(u_owner, 'aal1');
  who_aal1 := public.admin_whoami();
  begin perform public.admin_dashboard_summary(d, d); exception when others then d_aal1_sum := (sqlstate = '42501'); end;
  begin perform public.admin_dashboard_attention(); exception when others then d_aal1_att := (sqlstate = '42501'); end;

  -- disabled staff member
  reset role; perform pg_temp.as_user(u_off, 'aal2');
  begin perform public.admin_dashboard_summary(d, d); exception when others then d_off_sum := (sqlstate = '42501'); end;

  -- owner
  reset role; perform pg_temp.as_user(u_owner, 'aal2');
  who_owner := public.admin_whoami();
  sum_owner_nodemo := public.admin_dashboard_summary(d, d, false);
  sum_owner_demo := public.admin_dashboard_summary(d, d, true);
  att_owner := public.admin_dashboard_attention(false);
  begin perform public.admin_dashboard_summary(d, d - 1); exception when others then d_range := (sqlstate = '22023'); end;

  -- analyst
  reset role; perform pg_temp.as_user(u_analyst, 'aal2');
  sum_analyst := public.admin_dashboard_summary(d, d, true);
  att_analyst := public.admin_dashboard_attention(true);
  select count(*) into orders_analyst from public.orders;

  -- support agent
  reset role; perform pg_temp.as_user(u_support, 'aal2');
  att_support := public.admin_dashboard_attention(true);
  select count(*) into orders_support from public.orders;
  begin perform public.admin_dashboard_summary(d, d); exception when others then d_support_sum := (sqlstate = '42501'); end;

  -- anon (not signed in)
  reset role; execute 'set local role anon';
  begin perform public.admin_dashboard_summary(d, d); exception when others then d_anon_sum := (sqlstate = '42501'); end;
  begin perform public.admin_dashboard_attention(); exception when others then d_anon_att := (sqlstate = '42501'); end;
  reset role;

  -- ---------- checks (each line adds 1) ----------
  n := n + 1; if not coalesce((who_cust->>'is_staff')::boolean = false, false) then failed := failed || ' [customer is_staff false]'; end if;
  n := n + 1; if orders_cust <> 0 then failed := failed || ' [customer sees no orders]'; end if;
  n := n + 1; if not d_cust_sum then failed := failed || ' [customer summary denied]'; end if;
  n := n + 1; if not d_cust_att then failed := failed || ' [customer attention denied]'; end if;
  n := n + 1; if not d_private then failed := failed || ' [settings_private closed]'; end if;

  n := n + 1; if not coalesce((who_aal1->>'is_staff')::boolean = false, false) then failed := failed || ' [aal1 is_staff false]'; end if;
  n := n + 1; if not d_aal1_sum then failed := failed || ' [aal1 summary denied]'; end if;
  n := n + 1; if not d_aal1_att then failed := failed || ' [aal1 attention denied]'; end if;
  n := n + 1; if not d_off_sum then failed := failed || ' [disabled staff denied]'; end if;

  n := n + 1; if not coalesce((who_owner->>'is_staff')::boolean, false) then failed := failed || ' [owner is_staff]'; end if;
  n := n + 1; if jsonb_array_length(who_owner->'permissions') <> 25 then failed := failed || ' [owner 25 permissions]'; end if;
  n := n + 1; if (sum_owner_nodemo->'current'->>'orders')::integer <> 0 then failed := failed || ' [demo hidden by default]'; end if;
  n := n + 1; if (sum_owner_demo->'current'->>'orders')::integer <> 1 then failed := failed || ' [demo shown when asked: 1 order]'; end if;
  n := n + 1; if (sum_owner_demo->'current'->>'order_value_minor')::bigint <> 10000 then failed := failed || ' [order value 10000]'; end if;
  n := n + 1; if jsonb_array_length(sum_owner_demo->'daily') <> 1 then failed := failed || ' [daily has 1 row]'; end if;
  n := n + 1; if (sum_owner_demo->'previous'->>'orders')::integer <> 0 then failed := failed || ' [previous period empty]'; end if;
  n := n + 1; if not d_range then failed := failed || ' [bad range refused]'; end if;
  n := n + 1; if (att_owner->>'new_orders') is not null and (att_owner->>'reviews_pending') is not null
                and (att_owner->>'low_stock') is not null and (att_owner->>'refunds_pending') is not null then null;
              else failed := failed || ' [owner sees every count]'; end if;

  n := n + 1; if (sum_analyst->'current'->>'orders')::integer <> 1 then failed := failed || ' [analyst summary works]'; end if;
  n := n + 1; if (att_analyst->>'new_orders') is null then failed := failed || ' [analyst sees order counts]'; end if;
  n := n + 1; if (att_analyst->>'low_stock') is null then failed := failed || ' [analyst sees stock counts]'; end if;
  n := n + 1; if (att_analyst->>'returns_open') is not null then failed := failed || ' [analyst no returns count]'; end if;
  n := n + 1; if (att_analyst->>'support_open') is not null then failed := failed || ' [analyst no support count]'; end if;
  n := n + 1; if (att_analyst->>'refunds_pending') is not null then failed := failed || ' [analyst no refund count]'; end if;
  n := n + 1; if (att_analyst->>'reviews_pending') is not null then failed := failed || ' [analyst no review count]'; end if;
  n := n + 1; if orders_analyst < 1 then failed := failed || ' [analyst can read orders]'; end if;

  n := n + 1; if not d_support_sum then failed := failed || ' [support agent summary denied]'; end if;
  n := n + 1; if (att_support->>'support_open') is null then failed := failed || ' [support sees support count]'; end if;
  n := n + 1; if (att_support->>'returns_open') is null then failed := failed || ' [support sees returns count]'; end if;
  n := n + 1; if (att_support->>'low_stock') is not null then failed := failed || ' [support no stock count]'; end if;
  n := n + 1; if (att_support->>'reviews_pending') is not null then failed := failed || ' [support no review count]'; end if;

  n := n + 1; if not (d_anon_sum and d_anon_att) then failed := failed || ' [anon cannot call functions]'; end if;
  n := n + 1; if orders_support < 1 then failed := failed || ' [support can read orders]'; end if;

  if failed <> '' then
    raise exception 'FAILED:%', failed;
  end if;
  raise exception 'ALL % CHECKS PASSED', n;
end;
$t$;

-- END OF FILE
