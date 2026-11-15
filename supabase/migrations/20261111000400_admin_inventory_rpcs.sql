-- @path: supabase/migrations/20261111000400_admin_inventory_rpcs.sql
-- Smart Fashion | Phase 8-C | inventory: safe database functions for the admin Inventory page (PLAN_P8_inventory 005).
-- Every function checks the caller itself (has_permission), then does its whole job in ONE transaction.
-- Errors start with a code: VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, CONFLICT_VERSION.
-- Functions here:
--   admin_inventory_adjust(variant, mode, quantity, reason, note, expected_on_hand)
--        add / remove / set a counted number. Needs inventory.manage. Writes the stock number AND one history row (inventory_movements)
--        in the same step. Stock can never go below the units reserved for open orders (D10). Locks the inventory row first.
--   admin_inventory_set_threshold(variant, threshold)   low-stock warning level (0 = warning off). Needs inventory.manage.
--   admin_inventory_list(query)        one row per size (variant): search, filter all/low/out, sort, paging. Needs inventory.view or manage.
--   admin_inventory_history(variant, page, page_size)   the adjustment history of one size (newest first).
--   admin_inventory_stockouts(days, min_count, limit)   products whose sizes hit zero often.
-- The admin reason keys (restock, correction, damaged, lost, other) are stored in inventory_movements.reference_type as
-- 'admin_<key>' and mapped to the ledger reason: restock, lost, other -> 'adjustment'; correction -> 'correction'; damaged -> 'damage'.
-- History is append-only (nothing here updates or deletes ledger rows). Sales and return restocks keep their own reasons.
-- Safe to re-run. Run it in the Supabase SQL Editor (development project first).

-- ---------------------------------------------------------------------------
-- admin_inventory_adjust -> { variant_id, on_hand, reserved, available, delta, movement_id }
--   p_mode: 'add' (quantity 1+), 'remove' (quantity 1+), 'set' (the counted number, 0+)
--   p_expected_on_hand: optional; when given and the stock has changed since, the call is refused (CONFLICT_VERSION).
-- ---------------------------------------------------------------------------
create or replace function public.admin_inventory_adjust(
  p_variant_id       uuid,
  p_mode             text,
  p_quantity         integer,
  p_reason           text,
  p_note             text default null,
  p_expected_on_hand integer default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_inv     record;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_new     integer;
  v_delta   integer;
  v_move    bigint;
  v_ledger  text;
begin
  if not public.has_permission('inventory.manage') then
    raise exception 'FORBIDDEN: you may not change stock' using errcode = 'P0001';
  end if;
  if p_variant_id is null then
    raise exception 'VALIDATION_FAILED: choose a size first' using errcode = '22023';
  end if;
  if p_mode is null or p_mode not in ('add', 'remove', 'set') then
    raise exception 'VALIDATION_FAILED: choose add, remove or set' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 1000000 then
    raise exception 'VALIDATION_FAILED: enter a whole number of 0 or more' using errcode = '22023';
  end if;
  if p_mode in ('add', 'remove') and p_quantity < 1 then
    raise exception 'VALIDATION_FAILED: enter at least 1 unit' using errcode = '22023';
  end if;
  v_ledger := case p_reason
    when 'restock' then 'adjustment'
    when 'correction' then 'correction'
    when 'damaged' then 'damage'
    when 'lost' then 'adjustment'
    when 'other' then 'adjustment'
    else null
  end;
  if v_ledger is null then
    raise exception 'VALIDATION_FAILED: choose a reason' using errcode = '22023';
  end if;
  if v_note is not null and length(v_note) > 300 then
    raise exception 'VALIDATION_FAILED: the note can have at most 300 characters' using errcode = '22023';
  end if;
  if p_reason = 'other' and (v_note is null or length(v_note) < 3) then
    raise exception 'VALIDATION_FAILED: add a short note when the reason is "other"' using errcode = '22023';
  end if;

  -- Lock the stock row so two people changing the same size run one after the other.
  select i.on_hand, i.reserved into v_inv
  from public.inventory i
  join public.product_variants v on v.id = i.variant_id and v.deleted_at is null
  where i.variant_id = p_variant_id
  for update of i;
  if not found then
    raise exception 'NOT_FOUND: this size has no stock record' using errcode = 'P0002';
  end if;
  if p_expected_on_hand is not null and p_expected_on_hand <> v_inv.on_hand then
    raise exception 'CONFLICT_VERSION: the stock changed since you opened this. Reload and try again.' using errcode = 'P0001';
  end if;

  v_new := case p_mode
    when 'add' then v_inv.on_hand + p_quantity
    when 'remove' then v_inv.on_hand - p_quantity
    else p_quantity
  end;
  if v_new < 0 then
    raise exception 'VALIDATION_FAILED: you cannot remove more than the % units on hand', v_inv.on_hand using errcode = '22023';
  end if;
  if v_new > 1000000 then
    raise exception 'VALIDATION_FAILED: the stock number is too large' using errcode = '22023';
  end if;
  if v_new < v_inv.reserved then
    raise exception 'VALIDATION_FAILED: stock cannot go below the % units held for open orders', v_inv.reserved using errcode = '22023';
  end if;
  v_delta := v_new - v_inv.on_hand;
  if v_delta = 0 then
    raise exception 'VALIDATION_FAILED: the stock is already that number' using errcode = '22023';
  end if;

  update public.inventory i set on_hand = v_new where i.variant_id = p_variant_id;

  insert into public.inventory_movements (variant_id, delta, reason, reference_type, note, actor_id)
  values (p_variant_id, v_delta, v_ledger, 'admin_' || p_reason, v_note, (select auth.uid()))
  returning id into v_move;

  perform private.catalog_audit('inventory.adjust', 'inventory', p_variant_id,
    jsonb_build_object('mode', p_mode, 'reason', p_reason, 'from', v_inv.on_hand, 'to', v_new, 'delta', v_delta));

  return jsonb_build_object(
    'variant_id', p_variant_id, 'on_hand', v_new, 'reserved', v_inv.reserved,
    'available', v_new - v_inv.reserved, 'delta', v_delta, 'movement_id', v_move);
end;
$$;

-- ---------------------------------------------------------------------------
-- admin_inventory_set_threshold -> { variant_id, low_stock_threshold }   0 turns the low-stock warning off
-- ---------------------------------------------------------------------------
create or replace function public.admin_inventory_set_threshold(p_variant_id uuid, p_threshold integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old integer;
begin
  if not public.has_permission('inventory.manage') then
    raise exception 'FORBIDDEN: you may not change stock settings' using errcode = 'P0001';
  end if;
  if p_variant_id is null then
    raise exception 'VALIDATION_FAILED: choose a size first' using errcode = '22023';
  end if;
  if p_threshold is null or p_threshold < 0 or p_threshold > 10000 then
    raise exception 'VALIDATION_FAILED: the low-stock level must be a whole number from 0 to 10000' using errcode = '22023';
  end if;

  select i.low_stock_threshold into v_old
  from public.inventory i
  join public.product_variants v on v.id = i.variant_id and v.deleted_at is null
  where i.variant_id = p_variant_id
  for update of i;
  if not found then
    raise exception 'NOT_FOUND: this size has no stock record' using errcode = 'P0002';
  end if;

  if v_old <> p_threshold then
    update public.inventory i set low_stock_threshold = p_threshold where i.variant_id = p_variant_id;
    perform private.catalog_audit('inventory.threshold', 'inventory', p_variant_id,
      jsonb_build_object('from', v_old, 'to', p_threshold));
  end if;
  return jsonb_build_object('variant_id', p_variant_id, 'low_stock_threshold', p_threshold);
end;
$$;

-- ---------------------------------------------------------------------------
-- admin_inventory_list(query) -> { total, counts: { all, low, out }, rows: [...] }
--   query = { search?, filter? 'all'|'low'|'out', sort? , direction? 'asc'|'desc', page?, page_size? (1 to 5000) }
--   sort: product, sku, color, size, on_hand, reserved, available, threshold, updated_at
--   status: out = available 0 or less; low = a threshold above 0 and available at or below it; otherwise ok.
--   counts are for the search text, before the filter (they feed the tab numbers).
--   Row: variant_id, product_id, product_name, product_slug, sku, color, size, is_active, on_hand, reserved, available,
--        low_stock_threshold, updated_at, status
-- ---------------------------------------------------------------------------
create or replace function public.admin_inventory_list(p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search  text := left(lower(btrim(coalesce(p_query ->> 'search', ''))), 80);
  v_filter  text := coalesce(nullif(p_query ->> 'filter', ''), 'all');
  v_sort    text := coalesce(nullif(p_query ->> 'sort', ''), 'product');
  v_dir     text := case when lower(coalesce(p_query ->> 'direction', '')) = 'desc' then 'desc' else 'asc' end;
  v_page    integer;
  v_size    integer;
  v_expr    text;
  v_out     jsonb;
begin
  if not (public.has_permission('inventory.view') or public.has_permission('inventory.manage')) then
    raise exception 'FORBIDDEN: you may not see stock' using errcode = 'P0001';
  end if;
  if v_filter not in ('all', 'low', 'out') then
    raise exception 'VALIDATION_FAILED: filter must be all, low or out' using errcode = '22023';
  end if;
  v_expr := case v_sort
    when 'product' then 'lower(f.product_name), lower(f.color), f.size'
    when 'sku' then 'lower(f.sku)'
    when 'color' then 'lower(f.color)'
    when 'size' then 'f.size'
    when 'on_hand' then 'f.on_hand'
    when 'reserved' then 'f.reserved'
    when 'available' then 'f.available'
    when 'threshold' then 'f.low_stock_threshold'
    when 'updated_at' then 'f.updated_at'
    else null
  end;
  if v_expr is null then
    raise exception 'VALIDATION_FAILED: unknown sort' using errcode = '22023';
  end if;
  v_size := least(greatest(coalesce(nullif(p_query ->> 'page_size', '')::integer, 20), 1), 5000);
  v_page := greatest(coalesce(nullif(p_query ->> 'page', '')::integer, 1), 1);

  execute format($q$
    with b as (
      select v.id as variant_id, p.id as product_id, p.name as product_name, p.slug as product_slug,
             v.sku, c.name as color, v.size, v.is_active,
             i.on_hand, i.reserved, i.on_hand - i.reserved as available, i.low_stock_threshold, i.updated_at,
             case when i.on_hand - i.reserved <= 0 then 'out'
                  when i.low_stock_threshold > 0 and i.on_hand - i.reserved <= i.low_stock_threshold then 'low'
                  else 'ok' end as status
      from public.inventory i
      join public.product_variants v on v.id = i.variant_id and v.deleted_at is null
      join public.products p on p.id = v.product_id and p.deleted_at is null
      join public.product_colors c on c.id = v.color_id
      where $1 = ''
         or position($1 in lower(p.name)) > 0
         or position($1 in lower(v.sku)) > 0
         or position($1 in lower(v.size)) > 0
         or position($1 in lower(c.name)) > 0
    ),
    f as (select b.* from b where $2 = 'all' or b.status = $2),
    n as (select f.*, row_number() over (order by %s %s, f.variant_id) as rn from f)
    select jsonb_build_object(
      'total', (select count(*) from f),
      'counts', (select jsonb_build_object('all', count(*), 'low', count(*) filter (where b.status = 'low'),
                                           'out', count(*) filter (where b.status = 'out')) from b),
      'rows', coalesce((select jsonb_agg(to_jsonb(n) - 'rn' order by n.rn) from n where n.rn > $4 and n.rn <= $4 + $3), '[]'::jsonb))
  $q$, v_expr, v_dir)
  into v_out
  using v_search, v_filter, v_size, (v_page - 1) * v_size;

  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------
-- admin_inventory_history(variant, page, page_size) -> { variant: {...}, total, rows: [...] }
--   Row: id, delta, reason (ledger reason), reason_key (admin key when the admin made it, else the ledger reason), note,
--        actor_id, actor_name, reference_type, reference_id, created_at   (newest first)
-- ---------------------------------------------------------------------------
create or replace function public.admin_inventory_history(p_variant_id uuid, p_page integer default 1, p_page_size integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_size    integer := least(greatest(coalesce(p_page_size, 20), 1), 100);
  v_page    integer := greatest(coalesce(p_page, 1), 1);
  v_variant jsonb;
  v_total   integer;
  v_rows    jsonb;
begin
  if not (public.has_permission('inventory.view') or public.has_permission('inventory.manage')) then
    raise exception 'FORBIDDEN: you may not see stock' using errcode = 'P0001';
  end if;
  if p_variant_id is null then
    raise exception 'VALIDATION_FAILED: choose a size first' using errcode = '22023';
  end if;

  select jsonb_build_object(
           'variant_id', v.id, 'product_id', p.id, 'product_name', p.name, 'sku', v.sku, 'color', c.name, 'size', v.size,
           'on_hand', i.on_hand, 'reserved', i.reserved, 'available', i.on_hand - i.reserved,
           'low_stock_threshold', i.low_stock_threshold)
    into v_variant
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.product_colors c on c.id = v.color_id
  join public.inventory i on i.variant_id = v.id
  where v.id = p_variant_id;
  if v_variant is null then
    raise exception 'NOT_FOUND: size not found' using errcode = 'P0002';
  end if;

  select count(*) into v_total from public.inventory_movements m where m.variant_id = p_variant_id;

  select coalesce(jsonb_agg(t.j order by t.created_at desc, t.id desc), '[]'::jsonb) into v_rows
  from (
    select m.id, m.created_at,
           jsonb_build_object(
             'id', m.id, 'delta', m.delta, 'reason', m.reason,
             'reason_key', case when m.reference_type is not null and starts_with(m.reference_type, 'admin_')
                                then substr(m.reference_type, 7) else m.reason end,
             'note', m.note, 'actor_id', m.actor_id, 'actor_name', pr.full_name,
             'reference_type', m.reference_type, 'reference_id', m.reference_id, 'created_at', m.created_at) as j
    from public.inventory_movements m
    left join public.profiles pr on pr.id = m.actor_id
    where m.variant_id = p_variant_id
    order by m.created_at desc, m.id desc
    limit v_size offset (v_page - 1) * v_size
  ) t;

  return jsonb_build_object('variant', v_variant, 'total', v_total, 'rows', v_rows);
end;
$$;

-- ---------------------------------------------------------------------------
-- admin_inventory_stockouts(days, min_count, limit) -> [{ product_id, product_name, product_slug, stockouts, variants_affected,
--                                                       last_stockout_at, out_now }]
--   A stockout = a ledger row that took a size from stock above zero down to zero (running total of the ledger).
--   Products with at least min_count of them in the last N days, most first. out_now = sizes with no available stock today.
-- ---------------------------------------------------------------------------
create or replace function public.admin_inventory_stockouts(p_days integer default 90, p_min_count integer default 2, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_days  integer := least(greatest(coalesce(p_days, 90), 1), 730);
  v_min   integer := least(greatest(coalesce(p_min_count, 2), 1), 100);
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_out   jsonb;
begin
  if not (public.has_permission('inventory.view') or public.has_permission('inventory.manage')) then
    raise exception 'FORBIDDEN: you may not see stock' using errcode = 'P0001';
  end if;

  with led as (
    select m.variant_id, m.created_at, m.delta,
           sum(m.delta) over (partition by m.variant_id order by m.created_at, m.id) as after_qty
    from public.inventory_movements m
  ),
  ev as (
    select l.variant_id, l.created_at
    from led l
    where l.delta < 0 and l.after_qty <= 0 and l.after_qty - l.delta > 0
      and l.created_at >= now() - make_interval(days => v_days)
  ),
  per as (
    select p.id as product_id, p.name as product_name, p.slug as product_slug,
           count(*)::integer as stockouts,
           count(distinct e.variant_id)::integer as variants_affected,
           max(e.created_at) as last_stockout_at
    from ev e
    join public.product_variants v on v.id = e.variant_id
    join public.products p on p.id = v.product_id and p.deleted_at is null
    group by p.id, p.name, p.slug
    having count(*) >= v_min
    order by count(*) desc, max(e.created_at) desc
    limit v_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', per.product_id, 'product_name', per.product_name, 'product_slug', per.product_slug,
           'stockouts', per.stockouts, 'variants_affected', per.variants_affected, 'last_stockout_at', per.last_stockout_at,
           'out_now', (select count(*) from public.product_variants v2
                       join public.inventory i2 on i2.variant_id = v2.id
                       where v2.product_id = per.product_id and v2.deleted_at is null and i2.on_hand - i2.reserved <= 0))
         order by per.stockouts desc, per.last_stockout_at desc), '[]'::jsonb)
    into v_out
  from per;

  return v_out;
end;
$$;

-- Who may call what: signed-in users only; each function then checks has_permission() itself.
revoke all on function public.admin_inventory_adjust(uuid, text, integer, text, text, integer) from public, anon;
revoke all on function public.admin_inventory_set_threshold(uuid, integer) from public, anon;
revoke all on function public.admin_inventory_list(jsonb) from public, anon;
revoke all on function public.admin_inventory_history(uuid, integer, integer) from public, anon;
revoke all on function public.admin_inventory_stockouts(integer, integer, integer) from public, anon;
grant execute on function public.admin_inventory_adjust(uuid, text, integer, text, text, integer) to authenticated;
grant execute on function public.admin_inventory_set_threshold(uuid, integer) to authenticated;
grant execute on function public.admin_inventory_list(jsonb) to authenticated;
grant execute on function public.admin_inventory_history(uuid, integer, integer) to authenticated;
grant execute on function public.admin_inventory_stockouts(integer, integer, integer) to authenticated;

-- END OF FILE
