-- @path: supabase/migrations/20261111000900_admin_coupons_rpcs.sql
-- Smart Fashion | Phase 8-H | admin Coupons (PART 7 section 10)
-- Permission: coupons.manage (the only coupon permission that exists). Every function checks it and a verified second factor
-- (has_permission does both). The browser never writes `coupons` directly through these screens.
-- The real discount is still decided ONLY by quote_cart / create_order_tx. These functions never calculate a discount.
-- Percent coupons keep basis points in discount_value (1000 = 10%); the admin sees a plain percent.
-- "Times used" counts redemptions in status pending or redeemed (the same rule quote_cart uses).
-- State words are WORKED OUT here, never stored: disabled > expired (ends_at <= now) > scheduled (starts_at > now)
-- > used_up > active.
-- ASSUMED, check with t14: the audit trigger on `coupons` writes audit rows (these functions set app.actor_id for it), and the
-- touch trigger (attach_touch_trigger('public.coupons', true)) bumps `version` on every UPDATE.
-- Errors start with a code (VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, CONFLICT_VERSION).

create or replace view private.admin_coupon_base as
select
  c.id,
  c.code,
  c.description,
  c.discount_type as type,
  case when c.discount_type = 'percent' then (c.discount_value / 100.0)::numeric end as percent,
  case when c.discount_type = 'fixed' then c.discount_value end as amount_minor,
  c.min_order_minor,
  c.max_discount_minor,
  c.starts_at,
  c.ends_at,
  c.usage_limit_total as usage_limit,
  c.usage_limit_per_user as per_user_limit,
  c.first_order_only,
  c.excludes_discounted_items,
  c.is_active,
  c.version,
  c.is_demo,
  c.created_at,
  c.updated_at,
  u.used_count,
  case
    when not c.is_active then 'disabled'
    when c.ends_at is not null and c.ends_at <= now() then 'expired'
    when c.starts_at is not null and c.starts_at > now() then 'scheduled'
    when c.usage_limit_total is not null and u.used_count >= c.usage_limit_total then 'used_up'
    else 'active'
  end as state
from public.coupons c
cross join lateral (
  select count(*)::integer as used_count
  from public.coupon_redemptions cr
  where cr.coupon_id = c.id and cr.status in ('pending', 'redeemed')
) u
where c.deleted_at is null;

revoke all on private.admin_coupon_base from public, anon, authenticated;

-- ---- list ---------------------------------------------------------------------------------------------------------
create or replace function public.admin_coupons_list(p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_query ->> 'search', '')), '');
  v_like   text;
  v_filter text := coalesce(p_query ->> 'filter', 'all');
  v_sort   text := coalesce(p_query ->> 'sort', 'created_at');
  v_dir    text := case when p_query ->> 'direction' = 'asc' then 'asc' else 'desc' end;
  v_page   integer := greatest(coalesce(nullif(p_query ->> 'page', '')::integer, 1), 1);
  v_size   integer := least(greatest(coalesce(nullif(p_query ->> 'page_size', '')::integer, 25), 1), 5000);
  v_order  text;
  v_counts jsonb;
  v_total  bigint;
  v_rows   jsonb;
begin
  if not public.has_permission('coupons.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage coupons.' using errcode = '42501';
  end if;
  if v_filter not in ('all', 'active', 'scheduled', 'expired', 'disabled', 'used_up') then v_filter := 'all'; end if;
  v_order := case v_sort
    when 'code' then 'lower(b.code)'
    when 'ends_at' then 'b.ends_at'
    when 'starts_at' then 'b.starts_at'
    when 'used_count' then 'b.used_count'
    else 'b.created_at'
  end;
  v_like := case when v_search is null then null
                 else '%' || replace(replace(replace(lower(v_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;

  select jsonb_build_object(
    'all', count(*),
    'active', count(*) filter (where state = 'active'),
    'scheduled', count(*) filter (where state = 'scheduled'),
    'expired', count(*) filter (where state = 'expired'),
    'disabled', count(*) filter (where state = 'disabled'),
    'used_up', count(*) filter (where state = 'used_up'))
    into v_counts
  from private.admin_coupon_base;

  select count(*) into v_total
  from private.admin_coupon_base b
  where (v_like is null or lower(b.code) like v_like or lower(coalesce(b.description, '')) like v_like)
    and (v_filter = 'all' or b.state = v_filter);

  execute format(
    'select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (
       select b.* from private.admin_coupon_base b
       where ($1 is null or lower(b.code) like $1 or lower(coalesce(b.description, '''')) like $1)
         and ($2 = ''all'' or b.state = $2)
       order by %s %s nulls last, b.id
       limit $3 offset $4) t', v_order, v_dir)
    into v_rows
    using v_like, v_filter, v_size, (v_page - 1) * v_size;

  return jsonb_build_object('total', v_total, 'counts', v_counts, 'rows', v_rows);
end;
$$;

-- ---- one coupon with its usage ------------------------------------------------------------------------------------
create or replace function public.admin_coupon_get(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_coupon jsonb;
  v_usage  jsonb;
  v_recent jsonb;
begin
  if not public.has_permission('coupons.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage coupons.' using errcode = '42501';
  end if;
  select to_jsonb(b) into v_coupon from private.admin_coupon_base b where b.id = p_id;
  if v_coupon is null then
    raise exception 'NOT_FOUND: That coupon does not exist.' using errcode = 'P0002';
  end if;
  select jsonb_build_object(
           'pending', count(*) filter (where status = 'pending'),
           'redeemed', count(*) filter (where status = 'redeemed'),
           'released', count(*) filter (where status = 'released'),
           'discount_redeemed_minor', coalesce(sum(discount_minor) filter (where status = 'redeemed'), 0))
    into v_usage
  from public.coupon_redemptions where coupon_id = p_id;
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) into v_recent
  from (
    select o.id as order_id, o.order_number, cr.status, cr.discount_minor, cr.created_at
    from public.coupon_redemptions cr
    join public.orders o on o.id = cr.order_id
    where cr.coupon_id = p_id
    order by cr.created_at desc
    limit 10
  ) x;
  return jsonb_build_object('coupon', v_coupon, 'usage', v_usage, 'recent', v_recent);
end;
$$;

-- ---- create or edit -----------------------------------------------------------------------------------------------
-- p_id null = create. p_expected_version is required when editing (CONFLICT_VERSION if someone saved first).
-- p_data keys: code, description, type ('percent'|'fixed'), percent, amount_minor, min_order_minor, max_discount_minor,
-- starts_at, ends_at, usage_limit, per_user_limit, first_order_only, excludes_discounted_items, is_active.
create or replace function public.admin_coupon_save(p_id uuid, p_expected_version integer, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code    text;
  v_desc    text;
  v_type    text;
  v_value   bigint;
  v_max     bigint;
  v_min     bigint;
  v_start   timestamptz;
  v_end     timestamptz;
  v_total   integer;
  v_per     integer;
  v_old     record;
  v_id      uuid;
  v_version integer;
begin
  if not public.has_permission('coupons.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage coupons.' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'VALIDATION_FAILED: Missing coupon details.' using errcode = '22023';
  end if;

  begin
    v_code  := btrim(coalesce(p_data ->> 'code', ''));
    v_desc  := nullif(btrim(coalesce(p_data ->> 'description', '')), '');
    v_type  := p_data ->> 'type';
    v_min   := coalesce(nullif(p_data ->> 'min_order_minor', '')::bigint, 0);
    v_max   := nullif(p_data ->> 'max_discount_minor', '')::bigint;
    v_start := nullif(p_data ->> 'starts_at', '')::timestamptz;
    v_end   := nullif(p_data ->> 'ends_at', '')::timestamptz;
    v_total := nullif(p_data ->> 'usage_limit', '')::integer;
    v_per   := nullif(p_data ->> 'per_user_limit', '')::integer;
    if v_type = 'percent' then
      v_value := round((p_data ->> 'percent')::numeric * 100)::bigint;
    elsif v_type = 'fixed' then
      v_value := (p_data ->> 'amount_minor')::bigint;
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format then
    raise exception 'VALIDATION_FAILED: Some coupon values are not valid numbers or dates.' using errcode = '22023';
  end;

  if v_code !~ '^[A-Za-z0-9_-]{3,40}$' then
    raise exception 'VALIDATION_FAILED: Use 3 to 40 letters, numbers, hyphens or underscores for the code.' using errcode = '22023';
  end if;
  if v_desc is not null and length(v_desc) > 200 then
    raise exception 'VALIDATION_FAILED: The description is too long.' using errcode = '22023';
  end if;
  if v_type is null or v_type not in ('percent', 'fixed') then
    raise exception 'VALIDATION_FAILED: Choose percentage or fixed amount.' using errcode = '22023';
  end if;
  if v_type = 'percent' and (v_value is null or v_value < 1 or v_value > 10000) then
    raise exception 'VALIDATION_FAILED: The percentage must be from 0.01 to 100.' using errcode = '22023';
  end if;
  if v_type = 'fixed' and (v_value is null or v_value < 100) then
    raise exception 'VALIDATION_FAILED: A fixed discount must be at least Rs 1.' using errcode = '22023';
  end if;
  if v_type = 'fixed' and v_max is not null then
    raise exception 'VALIDATION_FAILED: A maximum discount applies only to percentage coupons.' using errcode = '22023';
  end if;
  if v_max is not null and v_max < 100 then
    raise exception 'VALIDATION_FAILED: The maximum discount must be at least Rs 1.' using errcode = '22023';
  end if;
  if v_min < 0 then
    raise exception 'VALIDATION_FAILED: The minimum order cannot be negative.' using errcode = '22023';
  end if;
  if v_start is not null and v_end is not null and v_end <= v_start then
    raise exception 'VALIDATION_FAILED: The end must be after the start.' using errcode = '22023';
  end if;
  if (v_total is not null and v_total < 1) or (v_per is not null and v_per < 1) then
    raise exception 'VALIDATION_FAILED: Limits must be 1 or more.' using errcode = '22023';
  end if;
  if v_total is not null and v_per is not null and v_per > v_total then
    raise exception 'VALIDATION_FAILED: The per-customer limit cannot be more than the total limit.' using errcode = '22023';
  end if;

  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);

  begin
    if p_id is null then
      insert into public.coupons (code, description, discount_type, discount_value, max_discount_minor, min_order_minor,
                                  excludes_discounted_items, first_order_only, starts_at, ends_at,
                                  usage_limit_total, usage_limit_per_user, is_active, created_by)
      values (v_code, v_desc, v_type, v_value, v_max, v_min,
              coalesce((p_data ->> 'excludes_discounted_items')::boolean, false),
              coalesce((p_data ->> 'first_order_only')::boolean, false),
              v_start, v_end, v_total, v_per,
              coalesce((p_data ->> 'is_active')::boolean, true), auth.uid())
      returning id, version into v_id, v_version;
      return jsonb_build_object('id', v_id, 'version', v_version, 'created', true);
    end if;

    select id, code, version into v_old from public.coupons where id = p_id and deleted_at is null for update;
    if not found then
      raise exception 'NOT_FOUND: That coupon does not exist.' using errcode = 'P0002';
    end if;
    if p_expected_version is null or v_old.version <> p_expected_version then
      raise exception 'CONFLICT_VERSION: This coupon was changed by someone else. Reload and try again.' using errcode = '40001';
    end if;
    if lower(v_old.code) <> lower(v_code)
       and exists (select 1 from public.coupon_redemptions where coupon_id = p_id) then
      raise exception 'VALIDATION_FAILED: A coupon that has been used cannot change its code. Disable it and make a new one.'
        using errcode = '22023';
    end if;

    update public.coupons set
      code = v_code, description = v_desc, discount_type = v_type, discount_value = v_value,
      max_discount_minor = v_max, min_order_minor = v_min,
      excludes_discounted_items = coalesce((p_data ->> 'excludes_discounted_items')::boolean, false),
      first_order_only = coalesce((p_data ->> 'first_order_only')::boolean, false),
      starts_at = v_start, ends_at = v_end,
      usage_limit_total = v_total, usage_limit_per_user = v_per,
      is_active = coalesce((p_data ->> 'is_active')::boolean, true)
    where id = p_id
    returning version into v_version;
    return jsonb_build_object('id', p_id, 'version', v_version, 'created', false);
  exception when unique_violation then
    raise exception 'VALIDATION_FAILED: That code is already used by another coupon.' using errcode = '22023';
  end;
end;
$$;

-- ---- switch on or off ---------------------------------------------------------------------------------------------
create or replace function public.admin_coupon_set_active(p_id uuid, p_active boolean, p_expected_version integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old     record;
  v_version integer;
begin
  if not public.has_permission('coupons.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage coupons.' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'VALIDATION_FAILED: Choose on or off.' using errcode = '22023';
  end if;
  select id, is_active, version into v_old from public.coupons where id = p_id and deleted_at is null for update;
  if not found then
    raise exception 'NOT_FOUND: That coupon does not exist.' using errcode = 'P0002';
  end if;
  if p_expected_version is not null and v_old.version <> p_expected_version then
    raise exception 'CONFLICT_VERSION: This coupon was changed by someone else. Reload and try again.' using errcode = '40001';
  end if;
  if v_old.is_active = p_active then
    return jsonb_build_object('id', p_id, 'is_active', p_active, 'version', v_old.version, 'changed', false);
  end if;
  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  update public.coupons set is_active = p_active where id = p_id returning version into v_version;
  return jsonb_build_object('id', p_id, 'is_active', p_active, 'version', v_version, 'changed', true);
end;
$$;

-- ---- delete (only a coupon nobody has ever used) ------------------------------------------------------------------
create or replace function public.admin_coupon_delete(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('coupons.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage coupons.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.coupons where id = p_id and deleted_at is null) then
    raise exception 'NOT_FOUND: That coupon does not exist.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.coupon_redemptions where coupon_id = p_id) then
    raise exception 'VALIDATION_FAILED: A coupon that has been used cannot be deleted. Disable it instead.' using errcode = '22023';
  end if;
  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  delete from public.coupons where id = p_id;
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

revoke all on function public.admin_coupons_list(jsonb) from public, anon;
revoke all on function public.admin_coupon_get(uuid) from public, anon;
revoke all on function public.admin_coupon_save(uuid, integer, jsonb) from public, anon;
revoke all on function public.admin_coupon_set_active(uuid, boolean, integer) from public, anon;
revoke all on function public.admin_coupon_delete(uuid) from public, anon;
grant execute on function public.admin_coupons_list(jsonb) to authenticated;
grant execute on function public.admin_coupon_get(uuid) to authenticated;
grant execute on function public.admin_coupon_save(uuid, integer, jsonb) to authenticated;
grant execute on function public.admin_coupon_set_active(uuid, boolean, integer) to authenticated;
grant execute on function public.admin_coupon_delete(uuid) to authenticated;

-- END OF FILE
