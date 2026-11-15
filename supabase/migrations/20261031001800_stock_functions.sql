-- Smart Fashion | Phase 1 step 3 part A | 002 stock reserve / release / convert (D10, PART 3.4 "Stock tables")
-- available = on_hand - reserved.
--   reserve_stock : holds stock for an order (all-or-nothing). Called by create_order_tx (part B) inside its transaction.
--   release_stock : gives the held stock back (cancel, payment failed, expiry). Safe to call twice.
--   convert_stock : the order is confirmed: held stock becomes SOLD (on_hand goes down, ledger row written). Safe to call twice.
-- SERVER ONLY: EXECUTE is revoked from visitors and signed-in users; only service_role (Edge Functions) and the database
-- owner (other SQL functions) can call these. A customer can never change stock.
-- Errors start with an application code, e.g. "OUT_OF_STOCK: ...", and carry a JSON "detail" the Edge Function can read.
-- Locking: reservation rows are locked FOR UPDATE and inventory rows are always touched in variant_id order, so two orders
-- competing for the same items cannot deadlock or oversell.
-- NOT here (part B): the 5-minute expiry job and the "lazy release at checkout" function. They will call release_stock.

-- ---------------------------------------------------------------------------
-- reserve_stock(order, items, expires_at) -> jsonb
--   p_items null  => use the order's own order_items (used for a re-reserve after expiry, D10)
--   p_items       => [{ "variant_id": "...", "quantity": 2 }, ...]
--   p_expires_at  => default now() + settings_private 'stock_reservation_minutes' (30 if unset)
-- Idempotent: an identical active reservation is left alone ("already_active").
-- ---------------------------------------------------------------------------
create or replace function public.reserve_stock(
  p_order_id   uuid,
  p_items      jsonb default null,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status       text;
  v_is_demo      boolean;
  v_minutes      integer;
  v_expires      timestamptz;
  v_items        jsonb;
  v_elem         jsonb;
  v_rec          record;
  v_inv          record;
  v_existing     record;
  v_has_existing boolean;
  v_available    integer;
  v_result       jsonb := '[]'::jsonb;
begin
  -- Lock the order row so reserve / release / convert for one order run one at a time.
  select o.order_status, o.is_demo into v_status, v_is_demo
  from public.orders o where o.id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;
  if v_status not in ('pending_payment', 'awaiting_confirmation', 'expired') then
    raise exception 'VALIDATION_FAILED: order status % cannot reserve stock', v_status using errcode = '22023';
  end if;

  -- Expiry time
  if p_expires_at is not null then
    v_expires := p_expires_at;
  else
    select case when jsonb_typeof(s.value) = 'number' then (s.value #>> '{}')::numeric::integer end
      into v_minutes
    from public.settings_private s where s.key = 'stock_reservation_minutes';
    if v_minutes is null or v_minutes < 1 or v_minutes > 1440 then
      v_minutes := 30;
    end if;
    v_expires := now() + make_interval(mins => v_minutes);
  end if;
  if v_expires <= now() then
    raise exception 'VALIDATION_FAILED: expires_at must be in the future' using errcode = '22023';
  end if;

  -- Items: given, or taken from the order
  if p_items is null then
    select coalesce(jsonb_agg(jsonb_build_object('variant_id', oi.variant_id, 'quantity', oi.quantity)), '[]'::jsonb)
      into v_items
    from public.order_items oi
    where oi.order_id = p_order_id and oi.variant_id is not null;
  else
    v_items := p_items;
  end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) < 1 or jsonb_array_length(v_items) > 50 then
    raise exception 'VALIDATION_FAILED: items must be a list of 1 to 50 lines' using errcode = '22023';
  end if;
  for v_elem in select e from jsonb_array_elements(v_items) as e loop
    if jsonb_typeof(v_elem) <> 'object'
       or coalesce(v_elem ->> 'variant_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_elem ->> 'quantity', '') !~ '^[0-9]{1,3}$'
       or (v_elem ->> 'quantity')::integer < 1 then
      raise exception 'VALIDATION_FAILED: each item needs a variant_id and a quantity of 1 or more' using errcode = '22023';
    end if;
  end loop;

  -- One pass per variant, always in variant_id order (prevents deadlocks).
  for v_rec in
    select t.variant_id, sum(t.quantity)::integer as quantity
    from (
      select (e ->> 'variant_id')::uuid as variant_id, (e ->> 'quantity')::integer as quantity
      from jsonb_array_elements(v_items) as e
    ) t
    group by t.variant_id
    order by t.variant_id
  loop
    select i.on_hand, i.reserved into v_inv
    from public.inventory i where i.variant_id = v_rec.variant_id for update;
    if not found then
      raise exception 'OUT_OF_STOCK: no stock record for this item'
        using detail = jsonb_build_object('variant_id', v_rec.variant_id, 'available', 0, 'requested', v_rec.quantity)::text;
    end if;

    select r.id, r.quantity, r.status into v_existing
    from public.stock_reservations r
    where r.order_id = p_order_id and r.variant_id = v_rec.variant_id
    for update;
    v_has_existing := found;

    if v_has_existing and v_existing.status = 'active' then
      if v_existing.quantity <> v_rec.quantity then
        raise exception 'VALIDATION_FAILED: an active reservation with a different quantity already exists' using errcode = '22023';
      end if;
      v_result := v_result || jsonb_build_object('variant_id', v_rec.variant_id, 'quantity', v_rec.quantity, 'result', 'already_active');
      continue;
    end if;
    if v_has_existing and v_existing.status = 'converted' then
      raise exception 'VALIDATION_FAILED: stock for this order was already converted to sold' using errcode = '22023';
    end if;

    v_available := v_inv.on_hand - v_inv.reserved;
    if v_available < v_rec.quantity then
      raise exception 'OUT_OF_STOCK: not enough stock'
        using detail = jsonb_build_object('variant_id', v_rec.variant_id, 'available', greatest(v_available, 0), 'requested', v_rec.quantity)::text;
    end if;

    update public.inventory i set reserved = i.reserved + v_rec.quantity where i.variant_id = v_rec.variant_id;

    if v_has_existing then
      -- re-reserve after a release/expiry (D10): reuse the row (one row per order+variant)
      update public.stock_reservations r
         set quantity = v_rec.quantity, status = 'active', expires_at = v_expires, released_at = null
       where r.id = v_existing.id;
    else
      insert into public.stock_reservations (order_id, variant_id, quantity, status, expires_at, is_demo)
      values (p_order_id, v_rec.variant_id, v_rec.quantity, 'active', v_expires, v_is_demo);
    end if;

    v_result := v_result || jsonb_build_object('variant_id', v_rec.variant_id, 'quantity', v_rec.quantity, 'result', 'reserved');
  end loop;

  return jsonb_build_object('order_id', p_order_id, 'expires_at', v_expires, 'items', v_result);
end;
$$;

-- ---------------------------------------------------------------------------
-- release_stock(order, final_status) -> jsonb
--   Gives back every ACTIVE reservation of the order. final_status: 'released' (cancel/fail) or 'expired' (timeout).
--   Safe to call twice: the second call finds nothing active and returns released = 0.
-- ---------------------------------------------------------------------------
create or replace function public.release_stock(
  p_order_id     uuid,
  p_final_status text default 'released'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rec   record;
  v_count integer := 0;
begin
  if p_final_status not in ('released', 'expired') then
    raise exception 'VALIDATION_FAILED: final status must be released or expired' using errcode = '22023';
  end if;
  perform 1 from public.orders o where o.id = p_order_id;
  if not found then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;

  for v_rec in
    select r.id, r.variant_id, r.quantity
    from public.stock_reservations r
    where r.order_id = p_order_id and r.status = 'active'
    order by r.variant_id
    for update
  loop
    update public.inventory i set reserved = i.reserved - v_rec.quantity where i.variant_id = v_rec.variant_id;
    update public.stock_reservations r
       set status = p_final_status, released_at = now()
     where r.id = v_rec.id;
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('order_id', p_order_id, 'released', v_count, 'status', p_final_status);
end;
$$;

-- ---------------------------------------------------------------------------
-- convert_stock(order) -> jsonb
--   The order is confirmed (online payment verified, or COD confirmed): held stock becomes sold.
--   on_hand and reserved both go down; one inventory_movements row (reason 'sale', negative) per variant.
--   Safe to call twice (second call returns already_converted = true).
--   If the reservation was released/expired, it raises RESERVATION_EXPIRED: re-reserve first (D10).
-- ---------------------------------------------------------------------------
create or replace function public.convert_stock(p_order_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_rec    record;
  v_count  integer := 0;
begin
  select o.order_status into v_status from public.orders o where o.id = p_order_id;
  if not found then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;
  if v_status = 'cancelled' then
    raise exception 'VALIDATION_FAILED: a cancelled order cannot be converted to sold' using errcode = '22023';
  end if;

  for v_rec in
    select r.id, r.variant_id, r.quantity, r.is_demo
    from public.stock_reservations r
    where r.order_id = p_order_id and r.status = 'active'
    order by r.variant_id
    for update
  loop
    update public.inventory i
       set on_hand = i.on_hand - v_rec.quantity,
           reserved = i.reserved - v_rec.quantity
     where i.variant_id = v_rec.variant_id;

    insert into public.inventory_movements (variant_id, delta, reason, reference_type, reference_id, note, is_demo)
    values (v_rec.variant_id, -v_rec.quantity, 'sale', 'order', p_order_id, 'reservation converted to sold', v_rec.is_demo);

    update public.stock_reservations r set status = 'converted' where r.id = v_rec.id;
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    perform 1 from public.stock_reservations r where r.order_id = p_order_id and r.status = 'converted';
    if found then
      return jsonb_build_object('order_id', p_order_id, 'converted', 0, 'already_converted', true);
    end if;
    raise exception 'RESERVATION_EXPIRED: this order has no active stock reservation' using errcode = 'P0001';
  end if;

  return jsonb_build_object('order_id', p_order_id, 'converted', v_count, 'already_converted', false);
end;
$$;

-- Server only. (Supabase grants EXECUTE on new functions to everyone by default, so it is removed explicitly.)
revoke all on function public.reserve_stock(uuid, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.release_stock(uuid, text) from public, anon, authenticated;
revoke all on function public.convert_stock(uuid) from public, anon, authenticated;
grant execute on function public.reserve_stock(uuid, jsonb, timestamptz) to service_role;
grant execute on function public.release_stock(uuid, text) to service_role;
grant execute on function public.convert_stock(uuid) to service_role;

-- END OF FILE
