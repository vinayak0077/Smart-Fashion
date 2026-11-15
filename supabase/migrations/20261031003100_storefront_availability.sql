-- Smart Fashion | Phase 2 | (added) storefront price and availability functions
-- Why: visitors cannot read public.inventory (CONTRACTS 6b rule 3), and the effective price must come from SQL,
-- not JavaScript (rule 1). These three read-only functions give the browser exactly that and nothing more:
-- a yes/no "in stock", a small "available" number per variant, and the effective price.
-- Price rule is the same as quote_cart (P1-21): sale price while sale_start <= now() < sale_end, else base price;
-- a variant price override REPLACES the sale price.
-- Only published, visible products and active variants are answered. Anything else returns no row.

-- 1. Product-level price and in-stock flag, for lists and cards. Up to 200 ids per call.
create or replace function public.storefront_pricing(p_product_ids uuid[])
returns table (product_id uuid, price_minor bigint, compare_at_minor bigint, in_stock boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
         case when p.sale_price_minor is not null and p.sale_start <= now() and now() < p.sale_end
              then p.sale_price_minor else p.base_price_minor end,
         case when p.sale_price_minor is not null and p.sale_start <= now() and now() < p.sale_end
              then p.base_price_minor else null end,
         exists (
           select 1
           from public.product_variants v
           join public.inventory i on i.variant_id = v.id
           where v.product_id = p.id and v.is_active and v.deleted_at is null and (i.on_hand - i.reserved) > 0
         )
  from public.products p
  where p.id = any (p_product_ids[1:200])
    and p.status = 'published' and p.deleted_at is null and (p.publish_at is null or p.publish_at <= now());
$$;

-- 2. Variant prices for one product page (override replaces sale).
create or replace function public.storefront_variant_prices(p_product_id uuid)
returns table (variant_id uuid, price_minor bigint, compare_at_minor bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id,
         coalesce(v.price_override_minor,
                  case when p.sale_price_minor is not null and p.sale_start <= now() and now() < p.sale_end
                       then p.sale_price_minor else p.base_price_minor end),
         case when v.price_override_minor is null and p.sale_price_minor is not null
                   and p.sale_start <= now() and now() < p.sale_end
              then p.base_price_minor else null end
  from public.product_variants v
  join public.products p on p.id = v.product_id
  where p.id = p_product_id
    and p.status = 'published' and p.deleted_at is null and (p.publish_at is null or p.publish_at <= now())
    and v.is_active and v.deleted_at is null;
$$;

-- 3. Units available per variant (on_hand - reserved), for size pickers and the cart. Up to 200 ids per call.
create or replace function public.get_availability(p_variant_ids uuid[])
returns table (variant_id uuid, available integer)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, greatest(i.on_hand - i.reserved, 0)
  from public.product_variants v
  join public.products p on p.id = v.product_id
  join public.inventory i on i.variant_id = v.id
  where v.id = any (p_variant_ids[1:200])
    and v.is_active and v.deleted_at is null
    and p.status = 'published' and p.deleted_at is null and (p.publish_at is null or p.publish_at <= now());
$$;

-- Defaults grant EXECUTE widely: set it explicitly. Visitors and signed-in users may call these.
revoke all on function public.storefront_pricing(uuid[]) from public;
revoke all on function public.storefront_variant_prices(uuid) from public;
revoke all on function public.get_availability(uuid[]) from public;
grant execute on function public.storefront_pricing(uuid[]) to anon, authenticated, service_role;
grant execute on function public.storefront_variant_prices(uuid) to anon, authenticated, service_role;
grant execute on function public.get_availability(uuid[]) to anon, authenticated, service_role;

-- END OF FILE
