-- Smart Fashion | Phase 1 step 3 part B | 004 review eligibility (D16) + product rating cache
-- Rule (D16): only a customer who received the product may review it, once per product.
--   "Received" = the customer's own order item, order_status 'delivered'.
-- public.check_review_eligibility(product, user) -> jsonb { eligible, reason, order_item_id }
--   reason: null | 'not_purchased' | 'not_delivered' | 'already_reviewed'
--   Used by the review-submit server function (step 4). Server only.
-- Rating cache: products.rating_avg / rating_count always equal the APPROVED reviews (recomputed by a trigger on reviews).

create or replace function public.check_review_eligibility(p_product_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_item   uuid;
  v_any    boolean;
begin
  if p_product_id is null or p_user_id is null then
    raise exception 'VALIDATION_FAILED: product and user are required' using errcode = '22023';
  end if;

  if exists (select 1 from public.reviews r where r.product_id = p_product_id and r.user_id = p_user_id) then
    return jsonb_build_object('eligible', false, 'reason', 'already_reviewed', 'order_item_id', null);
  end if;

  select oi.id into v_item
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where oi.product_id = p_product_id and o.user_id = p_user_id and o.order_status = 'delivered'
  order by o.delivered_at desc nulls last, o.placed_at desc
  limit 1;
  if found then
    return jsonb_build_object('eligible', true, 'reason', null, 'order_item_id', v_item);
  end if;

  select exists (
    select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
    where oi.product_id = p_product_id and o.user_id = p_user_id and o.order_status not in ('cancelled', 'expired')
  ) into v_any;

  return jsonb_build_object('eligible', false,
                            'reason', case when v_any then 'not_delivered' else 'not_purchased' end,
                            'order_item_id', null);
end;
$$;

revoke all on function public.check_review_eligibility(uuid, uuid) from public, anon, authenticated;
grant execute on function public.check_review_eligibility(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Rating cache
-- ---------------------------------------------------------------------------
create or replace function private.refresh_product_rating(p_product_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_avg   numeric;
  v_count integer;
begin
  select round(avg(r.rating)::numeric, 2), count(*)::integer into v_avg, v_count
  from public.reviews r where r.product_id = p_product_id and r.status = 'approved';
  update public.products p
     set rating_avg = case when v_count = 0 then null else v_avg end,
         rating_count = v_count
   where p.id = p_product_id
     and (p.rating_avg is distinct from case when v_count = 0 then null else v_avg end or p.rating_count <> v_count);
end;
$$;
revoke all on function private.refresh_product_rating(uuid) from public, anon, authenticated;

create or replace function private.reviews_rating_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform private.refresh_product_rating(old.product_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.product_id is distinct from old.product_id) then
    perform private.refresh_product_rating(new.product_id);
  end if;
  return null;
end;
$$;
revoke all on function private.reviews_rating_trigger() from public, anon, authenticated;

drop trigger if exists trg_reviews_rating on public.reviews;
create trigger trg_reviews_rating
  after insert or update of rating, status, product_id or delete on public.reviews
  for each row execute function private.reviews_rating_trigger();

-- Make sure the cache is right today (re-runnable).
do $$
declare v_id uuid;
begin
  for v_id in select p.id from public.products p loop
    perform private.refresh_product_rating(v_id);
  end loop;
end $$;

-- END OF FILE
