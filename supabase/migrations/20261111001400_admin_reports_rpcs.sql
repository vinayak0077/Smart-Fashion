-- @path: supabase/migrations/20261111001400_admin_reports_rpcs.sql
-- Smart Fashion | Phase 8-M | admin Analytics / Reports (PART 7 section 14)
-- ONE read-only function: admin_report_get(report, query) returns the rows of one of 12 reports.
-- Permission: analytics.view (has_permission also needs the verified second factor). The check runs FIRST.
-- Reports: revenue, orders, aov, products, categories, low_stock, acquisition, returning, coupons, cancellations, refunds, payment_failures.
-- p_query (all optional except the dates, which every report except low_stock needs):
--   from, to       dates (YYYY-MM-DD), India calendar days, both ends included. At most 731 days.
--   grouping       day | week | month (week starts on Monday). Day grouping is refused for more than 366 days.
--   include_demo   true to include rows marked is_demo. Default false (D23).
-- RULE "counted order" (logged as P8M-1): order_status is not cancelled or expired AND payment_status is paid, or was paid and later
--   refunded (partially_refunded, refunded). Online confirmed and Cash on Delivery collected both end up as payment_status paid.
--   Revenue = total_minor of counted orders, grouped by the India day the order was placed.
--   The "Refunded" column of the revenue report only counts refunds of counted orders, so Net = Revenue - Refunded never removes
--   money twice (a cancelled and refunded order is not revenue in the first place). The refunds report counts ALL processed refunds.
-- Every period report returns EVERY period in the range, with 0 where nothing happened (a real zero, not a made-up number).
-- Nothing is written. Card data is never read. Errors start with a code (FORBIDDEN, VALIDATION_FAILED).

create or replace function private.report_series(p_from date, p_to date, p_unit text)
returns setof date
language sql
stable
set search_path = ''
as $$
  select g::date
  from generate_series(date_trunc(p_unit, p_from::timestamp), date_trunc(p_unit, p_to::timestamp), ('1 ' || p_unit)::interval) as g
$$;
revoke all on function private.report_series(date, date, text) from public, anon, authenticated;

create or replace function public.admin_report_get(p_report text, p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_demo    boolean;
  v_unit    text;
  v_from    date;
  v_to      date;
  v_start   timestamptz;
  v_end     timestamptz;
  v_grouped boolean;
  v_rows    jsonb := '[]'::jsonb;
begin
  if not public.has_permission('analytics.view') then
    raise exception 'FORBIDDEN: You are not allowed to view reports.' using errcode = '42501';
  end if;
  if p_report is null or p_report not in ('revenue', 'orders', 'aov', 'products', 'categories', 'low_stock', 'acquisition',
                                          'returning', 'coupons', 'cancellations', 'refunds', 'payment_failures') then
    raise exception 'VALIDATION_FAILED: Choose one of the reports.' using errcode = '22023';
  end if;

  begin
    v_demo := coalesce((p_query ->> 'include_demo')::boolean, false);
    v_unit := coalesce(nullif(p_query ->> 'grouping', ''), 'day');
    v_from := nullif(p_query ->> 'from', '')::date;
    v_to   := nullif(p_query ->> 'to', '')::date;
  exception when others then
    raise exception 'VALIDATION_FAILED: Check the dates and the grouping.' using errcode = '22023';
  end;
  if v_unit not in ('day', 'week', 'month') then
    raise exception 'VALIDATION_FAILED: Group by day, week or month.' using errcode = '22023';
  end if;

  v_grouped := p_report in ('revenue', 'orders', 'aov', 'acquisition', 'returning', 'cancellations', 'refunds', 'payment_failures');

  if p_report <> 'low_stock' then
    if v_from is null or v_to is null or v_to < v_from then
      raise exception 'VALIDATION_FAILED: Choose a valid date range.' using errcode = '22023';
    end if;
    if (v_to - v_from) >= 731 then
      raise exception 'VALIDATION_FAILED: Choose at most two years.' using errcode = '22023';
    end if;
    if v_grouped and v_unit = 'day' and (v_to - v_from) >= 366 then
      raise exception 'VALIDATION_FAILED: For more than a year, group by week or month.' using errcode = '22023';
    end if;
    v_start := v_from::timestamp at time zone 'Asia/Kolkata';
    v_end   := (v_to + 1)::timestamp at time zone 'Asia/Kolkata';
  end if;

  if p_report = 'revenue' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'period', s.period, 'orders', coalesce(c.n, 0), 'revenue_minor', coalesce(c.v, 0),
             'refunded_minor', coalesce(r.v, 0), 'net_minor', coalesce(c.v, 0) - coalesce(r.v, 0)) order by s.period), '[]'::jsonb)
      into v_rows
    from private.report_series(v_from, v_to, v_unit) as s(period)
    left join (
      select date_trunc(v_unit, o.placed_at at time zone 'Asia/Kolkata')::date as period, count(*) as n, sum(o.total_minor) as v
      from public.orders o
      where o.placed_at >= v_start and o.placed_at < v_end
        and o.order_status not in ('cancelled', 'expired') and o.payment_status in ('paid', 'partially_refunded', 'refunded')
        and (v_demo or not o.is_demo)
      group by 1
    ) c on c.period = s.period
    left join (
      select date_trunc(v_unit, f.processed_at at time zone 'Asia/Kolkata')::date as period, sum(f.amount_minor) as v
      from public.refunds f
      join public.orders o on o.id = f.order_id
      where f.status = 'processed' and f.processed_at >= v_start and f.processed_at < v_end
        and o.order_status not in ('cancelled', 'expired') and o.payment_status in ('paid', 'partially_refunded', 'refunded')
        and (v_demo or not f.is_demo)
      group by 1
    ) r on r.period = s.period;

  elsif p_report = 'orders' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'period', s.period, 'orders', coalesce(c.n, 0), 'online_orders', coalesce(c.online_n, 0),
             'cod_orders', coalesce(c.cod_n, 0)) order by s.period), '[]'::jsonb)
      into v_rows
    from private.report_series(v_from, v_to, v_unit) as s(period)
    left join (
      select date_trunc(v_unit, o.placed_at at time zone 'Asia/Kolkata')::date as period, count(*) as n,
             count(*) filter (where o.payment_method = 'online') as online_n,
             count(*) filter (where o.payment_method = 'cod') as cod_n
      from public.orders o
      where o.placed_at >= v_start and o.placed_at < v_end and (v_demo or not o.is_demo)
      group by 1
    ) c on c.period = s.period;

  elsif p_report = 'aov' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'period', s.period, 'orders', coalesce(c.n, 0), 'revenue_minor', coalesce(c.v, 0),
             'aov_minor', case when coalesce(c.n, 0) > 0 then round(c.v::numeric / c.n)::bigint else 0 end) order by s.period), '[]'::jsonb)
      into v_rows
    from private.report_series(v_from, v_to, v_unit) as s(period)
    left join (
      select date_trunc(v_unit, o.placed_at at time zone 'Asia/Kolkata')::date as period, count(*) as n, sum(o.total_minor) as v
      from public.orders o
      where o.placed_at >= v_start and o.placed_at < v_end
        and o.order_status not in ('cancelled', 'expired') and o.payment_status in ('paid', 'partially_refunded', 'refunded')
        and (v_demo or not o.is_demo)
      group by 1
    ) c on c.period = s.period;

  elsif p_report = 'products' then
    select coalesce(jsonb_agg(jsonb_build_object('product_name', t.name, 'units', t.units, 'revenue_minor', t.rev)
                              order by t.rev desc, t.units desc, t.name), '[]'::jsonb)
      into v_rows
    from (
      select oi.product_name as name, sum(oi.quantity) as units, sum(oi.line_subtotal_minor) as rev
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
      where o.placed_at >= v_start and o.placed_at < v_end
        and o.order_status not in ('cancelled', 'expired') and o.payment_status in ('paid', 'partially_refunded', 'refunded')
        and (v_demo or not o.is_demo)
      group by oi.product_id, oi.product_name
      order by sum(oi.line_subtotal_minor) desc, sum(oi.quantity) desc, oi.product_name
      limit 20
    ) t;

  elsif p_report = 'categories' then
    -- A product that sits in two categories is counted in both, so these rows are not meant to be added together.
    select coalesce(jsonb_agg(jsonb_build_object('category_name', t.name, 'units', t.units, 'revenue_minor', t.rev)
                              order by t.rev desc, t.units desc, t.name), '[]'::jsonb)
      into v_rows
    from (
      select coalesce(par.name || ' > ', '') || c.name as name, sum(oi.quantity) as units, sum(oi.line_subtotal_minor) as rev
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
      join public.product_categories pc on pc.product_id = oi.product_id
      join public.categories c on c.id = pc.category_id and c.deleted_at is null
      left join public.categories par on par.id = c.parent_id
      where o.placed_at >= v_start and o.placed_at < v_end
        and o.order_status not in ('cancelled', 'expired') and o.payment_status in ('paid', 'partially_refunded', 'refunded')
        and (v_demo or not o.is_demo)
      group by c.id, par.name, c.name
      order by sum(oi.line_subtotal_minor) desc, sum(oi.quantity) desc, coalesce(par.name || ' > ', '') || c.name
      limit 20
    ) t;

  elsif p_report = 'low_stock' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'product_name', t.product_name, 'variant', t.variant, 'sku', t.sku,
             'available', t.available, 'low_stock_level', t.low_stock_level) order by t.available, t.product_name, t.sku), '[]'::jsonb)
      into v_rows
    from (
      select p.name as product_name, col.name || ' / ' || v.size as variant, v.sku,
             i.on_hand - i.reserved as available, i.low_stock_threshold as low_stock_level
      from public.inventory i
      join public.product_variants v on v.id = i.variant_id and v.deleted_at is null and v.is_active
      join public.products p on p.id = v.product_id and p.deleted_at is null and p.status <> 'archived'
      join public.product_colors col on col.id = v.color_id
      where i.on_hand - i.reserved <= i.low_stock_threshold and (v_demo or not i.is_demo)
      order by i.on_hand - i.reserved, p.name, v.sku
      limit 500
    ) t;

  elsif p_report = 'acquisition' then
    select coalesce(jsonb_agg(jsonb_build_object('period', s.period, 'new_customers', coalesce(c.n, 0)) order by s.period), '[]'::jsonb)
      into v_rows
    from private.report_series(v_from, v_to, v_unit) as s(period)
    left join (
      select date_trunc(v_unit, p.created_at at time zone 'Asia/Kolkata')::date as period, count(*) as n
      from public.profiles p
      where p.created_at >= v_start and p.created_at < v_end and (v_demo or not p.is_demo)
        and not exists (select 1 from public.staff_members sm where sm.user_id = p.id)
      group by 1
    ) c on c.period = s.period;

  elsif p_report = 'returning' then
    with co as (
      select o.placed_at, coalesce(o.user_id::text, lower(o.contact_email)) as k
      from public.orders o
      where o.placed_at < v_end
        and o.order_status not in ('cancelled', 'expired') and o.payment_status in ('paid', 'partially_refunded', 'refunded')
        and (v_demo or not o.is_demo)
    ), cur as (
      select distinct date_trunc(v_unit, co.placed_at at time zone 'Asia/Kolkata')::date as period, co.k
      from co
      where co.placed_at >= v_start
    ), flagged as (
      select cur.period, cur.k,
             exists (select 1 from co c2
                     where c2.k = cur.k
                       and c2.placed_at < greatest((cur.period::timestamp at time zone 'Asia/Kolkata'), v_start)) as is_returning
      from cur
    ), agg as (
      select f.period, count(*) as n, count(*) filter (where f.is_returning) as r
      from flagged f
      group by f.period
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'period', s.period, 'customers', coalesce(a.n, 0), 'returning_customers', coalesce(a.r, 0),
             'returning_percent', case when coalesce(a.n, 0) > 0 then round(100.0 * a.r / a.n, 1) else 0 end) order by s.period), '[]'::jsonb)
      into v_rows
    from private.report_series(v_from, v_to, v_unit) as s(period)
    left join agg a on a.period = s.period;

  elsif p_report = 'coupons' then
    select coalesce(jsonb_agg(jsonb_build_object('code', t.code, 'uses', t.uses, 'discount_minor', t.disc)
                              order by t.uses desc, t.disc desc, t.code), '[]'::jsonb)
      into v_rows
    from (
      select c.code, count(distinct o.id) as uses, sum(cr.discount_minor) as disc
      from public.coupon_redemptions cr
      join public.orders o on o.id = cr.order_id
      join public.coupons c on c.id = cr.coupon_id
      where cr.status <> 'released'
        and o.placed_at >= v_start and o.placed_at < v_end
        and o.order_status not in ('cancelled', 'expired') and o.payment_status in ('paid', 'partially_refunded', 'refunded')
        and (v_demo or not o.is_demo)
      group by c.id, c.code
      order by count(distinct o.id) desc, sum(cr.discount_minor) desc, c.code
      limit 100
    ) t;

  elsif p_report = 'cancellations' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'period', s.period, 'cancelled_orders', coalesce(c.n, 0), 'return_requests', coalesce(r.n, 0)) order by s.period), '[]'::jsonb)
      into v_rows
    from private.report_series(v_from, v_to, v_unit) as s(period)
    left join (
      select date_trunc(v_unit, coalesce(o.cancelled_at, o.updated_at) at time zone 'Asia/Kolkata')::date as period, count(*) as n
      from public.orders o
      where o.order_status = 'cancelled'
        and coalesce(o.cancelled_at, o.updated_at) >= v_start and coalesce(o.cancelled_at, o.updated_at) < v_end
        and (v_demo or not o.is_demo)
      group by 1
    ) c on c.period = s.period
    left join (
      select date_trunc(v_unit, q.created_at at time zone 'Asia/Kolkata')::date as period, count(*) as n
      from public.return_requests q
      where q.created_at >= v_start and q.created_at < v_end and (v_demo or not q.is_demo)
      group by 1
    ) r on r.period = s.period;

  elsif p_report = 'refunds' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'period', s.period, 'refund_count', coalesce(c.n, 0), 'refunded_minor', coalesce(c.v, 0)) order by s.period), '[]'::jsonb)
      into v_rows
    from private.report_series(v_from, v_to, v_unit) as s(period)
    left join (
      select date_trunc(v_unit, f.processed_at at time zone 'Asia/Kolkata')::date as period, count(*) as n, sum(f.amount_minor) as v
      from public.refunds f
      where f.status = 'processed' and f.processed_at >= v_start and f.processed_at < v_end and (v_demo or not f.is_demo)
      group by 1
    ) c on c.period = s.period;

  elsif p_report = 'payment_failures' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'period', s.period, 'failed_count', coalesce(c.n, 0), 'failed_minor', coalesce(c.v, 0)) order by s.period), '[]'::jsonb)
      into v_rows
    from private.report_series(v_from, v_to, v_unit) as s(period)
    left join (
      select date_trunc(v_unit, p.created_at at time zone 'Asia/Kolkata')::date as period, count(*) as n, sum(p.amount_minor) as v
      from public.payments p
      where p.provider <> 'cod' and p.status = 'failed'
        and p.created_at >= v_start and p.created_at < v_end and (v_demo or not p.is_demo)
      group by 1
    ) c on c.period = s.period;
  end if;

  return jsonb_build_object(
    'report', p_report,
    'from', v_from,
    'to', v_to,
    'grouping', case when v_grouped then v_unit end,
    'include_demo', v_demo,
    'rows', v_rows
  );
end;
$$;

revoke all on function public.admin_report_get(text, jsonb) from public, anon;
grant execute on function public.admin_report_get(text, jsonb) to authenticated;

-- END OF FILE
