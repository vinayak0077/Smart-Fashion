-- @path: supabase/migrations/20261110000200_admin_dashboard_rpcs.sql
-- Smart Fashion | Phase 7 | admin dashboard aggregate functions (PLAN_P7 025)
-- Two read-only functions that give the admin dashboard its real numbers:
--   admin_dashboard_summary(from, to, include_demo)  needs analytics.view: sales numbers for the range, the range before it,
--                                                    one row per day, top products, orders by status.
--   admin_dashboard_attention(include_demo)          any active staff with a verified second factor: counts of things waiting.
--                                                    Each count is returned ONLY if the person holds that module's permission,
--                                                    otherwise it is null (so each role sees only its own modules).
-- Both are SECURITY DEFINER (they read tables the browser may not), so each one checks has_permission() FIRST.
-- Demo rows (is_demo = true) are left out unless p_include_demo is true. Days are calendar days in Asia/Kolkata.
-- "Order value" counts orders in confirmed, processing, packed, shipped or delivered; cancelled, expired and
-- unpaid-online (pending_payment) orders are not sales.

create or replace function private.dashboard_period(p_start timestamptz, p_end timestamptz, p_include_demo boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with live as (
    select o.id, o.total_minor, o.user_id, o.contact_email
    from public.orders o
    where o.placed_at >= p_start and o.placed_at < p_end
      and o.order_status in ('confirmed','processing','packed','shipped','delivered')
      and (p_include_demo or not o.is_demo)
  )
  select jsonb_build_object(
    'orders',            (select count(*) from live),
    'order_value_minor', (select coalesce(sum(l.total_minor), 0) from live l),
    'units',             (select coalesce(sum(oi.quantity), 0) from public.order_items oi join live l on l.id = oi.order_id),
    'customers',         (select count(distinct coalesce(l.user_id::text, lower(l.contact_email))) from live l),
    'cancelled',         (select count(*) from public.orders o
                          where o.placed_at >= p_start and o.placed_at < p_end
                            and o.order_status = 'cancelled' and (p_include_demo or not o.is_demo)),
    'returns_requested', (select count(*) from public.return_requests r
                          where r.created_at >= p_start and r.created_at < p_end and (p_include_demo or not r.is_demo)),
    'refunded_minor',    (select coalesce(sum(f.amount_minor), 0) from public.refunds f
                          where f.status = 'processed' and f.processed_at >= p_start and f.processed_at < p_end
                            and (p_include_demo or not f.is_demo))
  );
$$;
revoke all on function private.dashboard_period(timestamptz, timestamptz, boolean) from public, anon, authenticated;

create or replace function public.admin_dashboard_summary(p_from date, p_to date, p_include_demo boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days       integer;
  v_start      timestamptz;
  v_end        timestamptz;
  v_prev_start timestamptz;
  v_daily      jsonb;
  v_top        jsonb;
  v_status     jsonb;
begin
  if not public.has_permission('analytics.view') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or (p_to - p_from) >= 366 then
    raise exception 'INVALID_RANGE' using errcode = '22023';
  end if;

  v_days       := (p_to - p_from) + 1;
  v_start      := p_from::timestamp at time zone 'Asia/Kolkata';
  v_end        := (p_to + 1)::timestamp at time zone 'Asia/Kolkata';
  v_prev_start := (p_from - v_days)::timestamp at time zone 'Asia/Kolkata';

  select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'orders', coalesce(x.n, 0), 'value_minor', coalesce(x.v, 0)) order by d.day), '[]'::jsonb)
    into v_daily
  from (select (p_from + g) as day from generate_series(0, v_days - 1) as g) d
  left join (
    select (o.placed_at at time zone 'Asia/Kolkata')::date as day, count(*) as n, sum(o.total_minor) as v
    from public.orders o
    where o.placed_at >= v_start and o.placed_at < v_end
      and o.order_status in ('confirmed','processing','packed','shipped','delivered')
      and (p_include_demo or not o.is_demo)
    group by 1
  ) x on x.day = d.day;

  select coalesce(jsonb_agg(jsonb_build_object('product_id', t.product_id, 'name', t.name, 'units', t.units, 'value_minor', t.value_minor)
                            order by t.units desc, t.value_minor desc), '[]'::jsonb)
    into v_top
  from (
    select oi.product_id, oi.product_name as name, sum(oi.quantity) as units,
           sum(oi.line_subtotal_minor - oi.line_discount_minor) as value_minor
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.placed_at >= v_start and o.placed_at < v_end
      and o.order_status in ('confirmed','processing','packed','shipped','delivered')
      and (p_include_demo or not o.is_demo)
    group by oi.product_id, oi.product_name
    order by sum(oi.quantity) desc, sum(oi.line_subtotal_minor - oi.line_discount_minor) desc
    limit 5
  ) t;

  select coalesce(jsonb_object_agg(s.order_status, s.n), '{}'::jsonb)
    into v_status
  from (
    select o.order_status, count(*) as n
    from public.orders o
    where o.placed_at >= v_start and o.placed_at < v_end and (p_include_demo or not o.is_demo)
    group by o.order_status
  ) s;

  return jsonb_build_object(
    'range',          jsonb_build_object('from', p_from, 'to', p_to),
    'previous_range', jsonb_build_object('from', p_from - v_days, 'to', p_from - 1),
    'include_demo',   p_include_demo,
    'current',        private.dashboard_period(v_start, v_end, p_include_demo),
    'previous',       private.dashboard_period(v_prev_start, v_start, p_include_demo),
    'daily',          v_daily,
    'top_products',   v_top,
    'status_counts',  v_status
  );
end;
$$;

create or replace function public.admin_dashboard_attention(p_include_demo boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_orders  boolean;
  v_returns boolean;
  v_pay     boolean;
  v_support boolean;
  v_reviews boolean;
  v_stock   boolean;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  v_orders  := public.has_permission('orders.view');
  v_returns := public.has_permission('returns.view');
  v_pay     := public.has_permission('payments.view');
  v_support := public.has_permission('support.view');
  v_reviews := public.has_permission('reviews.moderate');
  v_stock   := public.has_permission('inventory.view');

  return jsonb_build_object(
    'new_orders', case when v_orders then (select count(*) from public.orders o
        where o.first_viewed_at is null and o.order_status not in ('pending_payment','expired') and (p_include_demo or not o.is_demo)) end,
    'awaiting_confirmation', case when v_orders then (select count(*) from public.orders o
        where o.order_status = 'awaiting_confirmation' and (p_include_demo or not o.is_demo)) end,
    'to_pack', case when v_orders then (select count(*) from public.orders o
        where o.order_status in ('confirmed','processing') and (p_include_demo or not o.is_demo)) end,
    'orders_needing_attention', case when v_orders then (select count(*) from public.orders o
        where o.requires_attention and (p_include_demo or not o.is_demo)) end,
    'returns_open', case when v_returns then (select count(*) from public.return_requests r
        where r.status in ('submitted','under_review') and (p_include_demo or not r.is_demo)) end,
    'refunds_pending', case when v_pay then (select count(*) from public.refunds f
        where f.status = 'pending' and (p_include_demo or not f.is_demo)) end,
    'support_open', case when v_support then (select count(*) from public.support_requests s
        where s.status in ('open','pending_staff') and (p_include_demo or not s.is_demo)) end,
    'reviews_pending', case when v_reviews then (select count(*) from public.reviews r
        where r.status = 'pending' and (p_include_demo or not r.is_demo)) end,
    'low_stock', case when v_stock then (select count(*) from public.inventory i
        where i.on_hand - i.reserved > 0 and i.on_hand - i.reserved <= i.low_stock_threshold and (p_include_demo or not i.is_demo)) end,
    'out_of_stock', case when v_stock then (select count(*) from public.inventory i
        where i.on_hand - i.reserved <= 0 and (p_include_demo or not i.is_demo)) end
  );
end;
$$;

revoke all on function public.admin_dashboard_summary(date, date, boolean) from public, anon;
revoke all on function public.admin_dashboard_attention(boolean) from public, anon;
grant execute on function public.admin_dashboard_summary(date, date, boolean) to authenticated;
grant execute on function public.admin_dashboard_attention(boolean) to authenticated;

-- END OF FILE
