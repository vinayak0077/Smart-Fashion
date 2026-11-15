-- @path: supabase/migrations/20261111000100_admin_catalog_rpcs.sql
-- Smart Fashion | Phase 8-A | categories, collections, navigation: SEO columns, alias protection, safe database functions.
-- What this adds:
--   1. meta_title / meta_description on categories and collections (PART 7 section 8 asks for SEO fields).
--   2. A guard: the four alias collections (new-arrivals, sale, trending, featured) keep their address and cannot be deleted.
--   3. Functions the admin pages call. Each one checks the caller with has_permission() itself, then does its whole job
--      in ONE transaction: reorder, replace product assignment, safe delete (blocked while products still use the item).
--      Errors start with a code: VALIDATION_FAILED, FORBIDDEN, NOT_FOUND.
-- Safe to re-run. Run it in the Supabase SQL Editor (development project first).

-- 1. SEO columns (a table-level grant already covers new columns, so no new GRANT is needed)
alter table public.categories  add column if not exists meta_title text check (meta_title is null or length(meta_title) <= 160);
alter table public.categories  add column if not exists meta_description text check (meta_description is null or length(meta_description) <= 320);
alter table public.collections add column if not exists meta_title text check (meta_title is null or length(meta_title) <= 160);
alter table public.collections add column if not exists meta_description text check (meta_description is null or length(meta_description) <= 320);

-- 2. Alias collections: the storefront routes /new-arrivals, /sale, /trending, /featured look them up by slug.
create or replace function private.protect_alias_collections()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.slug in ('new-arrivals', 'sale', 'trending', 'featured') then
    if tg_op = 'DELETE' then
      raise exception 'VALIDATION_FAILED: the collection "%" is used by the storefront and cannot be deleted. Archive it instead.', old.slug using errcode = '23514';
    elsif new.slug is distinct from old.slug then
      raise exception 'VALIDATION_FAILED: the address of the collection "%" cannot be changed', old.slug using errcode = '23514';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_collections_alias_guard on public.collections;
create trigger trg_collections_alias_guard before update of slug or delete on public.collections
  for each row execute function private.protect_alias_collections();

-- Audit helper (same columns as private.staff_audit in migration 002800).
create or replace function private.catalog_audit(p_action text, p_entity_type text, p_entity_id uuid, p_summary jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_role text;
begin
  select r.key into v_role
  from public.staff_members sm join public.roles r on r.id = sm.role_id
  where sm.user_id = (select auth.uid());
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, summary)
  values ((select auth.uid()), v_role, p_action, p_entity_type, p_entity_id::text, coalesce(p_summary, '{}'::jsonb));
end;
$$;

-- 3a. How much is each category / collection used? (the admin pages show it and block unsafe deletes)
create or replace function public.admin_catalog_usage()
returns table (kind text, id uuid, product_count integer, child_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_permission('catalog.view') or public.has_permission('catalog.manage')) then
    raise exception 'FORBIDDEN: you may not view the catalog' using errcode = 'P0001';
  end if;
  return query
    select 'category'::text, c.id,
           (select count(*)::integer from public.product_categories pc join public.products p on p.id = pc.product_id
             where pc.category_id = c.id and p.deleted_at is null),
           (select count(*)::integer from public.categories k where k.parent_id = c.id and k.deleted_at is null)
    from public.categories c where c.deleted_at is null
    union all
    select 'collection'::text, c.id,
           (select count(*)::integer from public.collection_products cp join public.products p on p.id = cp.product_id
             where cp.collection_id = c.id and p.deleted_at is null),
           0
    from public.collections c where c.deleted_at is null;
end;
$$;

-- 3b. Reorder / re-parent categories. p_items = [{"id": "...", "parent_id": null|"...", "sort_order": 3}, ...]
-- "parent_id" is optional (left out = parent unchanged). Items that move to the top level are applied first, so moving
-- a parent and its child in one request works. The depth trigger on categories still blocks a third level.
create or replace function public.admin_categories_reorder(p_items jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e         jsonb;
  v_pass    integer;
  v_has_key boolean;
  v_parent  uuid;
  v_rows    integer;
  v_total   integer := 0;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not change categories' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 500 then
    raise exception 'VALIDATION_FAILED: send between 1 and 500 items' using errcode = '22023';
  end if;
  for v_pass in 1..2 loop
    for e in select value from jsonb_array_elements(p_items) loop
      v_has_key := e ? 'parent_id';
      v_parent  := case when v_has_key then nullif(e ->> 'parent_id', '')::uuid else null end;
      if (v_pass = 1) = not (v_has_key and v_parent is not null) then
        update public.categories c
           set sort_order = coalesce((e ->> 'sort_order')::integer, c.sort_order),
               parent_id  = case when v_has_key then v_parent else c.parent_id end
         where c.id = (e ->> 'id')::uuid and c.deleted_at is null;
        get diagnostics v_rows = row_count;
        if v_rows = 0 then
          raise exception 'NOT_FOUND: category' using errcode = 'P0001';
        end if;
        v_total := v_total + 1;
      end if;
    end loop;
  end loop;
  return v_total;
end;
$$;

-- 3c. Reorder collections. p_items = [{"id": "...", "sort_order": 3}, ...]
create or replace function public.admin_collections_reorder(p_items jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e       jsonb;
  v_rows  integer;
  v_total integer := 0;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not change collections' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 500 then
    raise exception 'VALIDATION_FAILED: send between 1 and 500 items' using errcode = '22023';
  end if;
  for e in select value from jsonb_array_elements(p_items) loop
    update public.collections c set sort_order = (e ->> 'sort_order')::integer
     where c.id = (e ->> 'id')::uuid and c.deleted_at is null;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'NOT_FOUND: collection' using errcode = 'P0001';
    end if;
    v_total := v_total + 1;
  end loop;
  return v_total;
end;
$$;

-- 3d. Replace the products of a category with exactly this list.
create or replace function public.admin_category_products_set(p_category_id uuid, p_product_ids uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ids   uuid[];
  v_found integer;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not change categories' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.categories c where c.id = p_category_id and c.deleted_at is null) then
    raise exception 'NOT_FOUND: category' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct u.pid), '{}') into v_ids from unnest(coalesce(p_product_ids, '{}')) as u(pid) where u.pid is not null;
  if cardinality(v_ids) > 2000 then
    raise exception 'VALIDATION_FAILED: at most 2000 products at once' using errcode = '22023';
  end if;
  select count(*) into v_found from public.products p where p.id = any (v_ids) and p.deleted_at is null;
  if v_found <> cardinality(v_ids) then
    raise exception 'VALIDATION_FAILED: one or more products do not exist' using errcode = '22023';
  end if;
  delete from public.product_categories pc where pc.category_id = p_category_id and not (pc.product_id = any (v_ids));
  insert into public.product_categories (product_id, category_id)
  select u.pid, p_category_id from unnest(v_ids) as u(pid)
  on conflict (product_id, category_id) do nothing;
  return jsonb_build_object('category_id', p_category_id, 'product_count', cardinality(v_ids));
end;
$$;

-- 3e. Replace the products of a MANUAL collection with exactly this list, in this order.
create or replace function public.admin_collection_products_set(p_collection_id uuid, p_product_ids uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_type  text;
  v_ids   uuid[];
  v_found integer;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not change collections' using errcode = 'P0001';
  end if;
  select c.type into v_type from public.collections c where c.id = p_collection_id and c.deleted_at is null;
  if v_type is null then
    raise exception 'NOT_FOUND: collection' using errcode = 'P0001';
  end if;
  if v_type <> 'manual' then
    raise exception 'VALIDATION_FAILED: only a manual collection has hand-picked products (this one fills itself)' using errcode = '22023';
  end if;
  -- remove duplicates but keep the first position of each product
  select coalesce(array_agg(d.pid order by d.first_pos), '{}') into v_ids
  from (select u.pid, min(u.ord) as first_pos
          from unnest(coalesce(p_product_ids, '{}')) with ordinality as u(pid, ord)
         where u.pid is not null group by u.pid) d;
  if cardinality(v_ids) > 2000 then
    raise exception 'VALIDATION_FAILED: at most 2000 products at once' using errcode = '22023';
  end if;
  select count(*) into v_found from public.products p where p.id = any (v_ids) and p.deleted_at is null;
  if v_found <> cardinality(v_ids) then
    raise exception 'VALIDATION_FAILED: one or more products do not exist' using errcode = '22023';
  end if;
  delete from public.collection_products cp where cp.collection_id = p_collection_id and not (cp.product_id = any (v_ids));
  insert into public.collection_products (collection_id, product_id, sort_order)
  select p_collection_id, u.pid, (u.ord - 1)::integer from unnest(v_ids) with ordinality as u(pid, ord)
  on conflict (collection_id, product_id) do update set sort_order = excluded.sort_order;
  return jsonb_build_object('collection_id', p_collection_id, 'product_count', cardinality(v_ids));
end;
$$;

-- 3f. Safe delete of a category: blocked while it has sub-categories, products or FAQs.
create or replace function public.admin_category_delete(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_slug     text;
  v_children integer;
  v_products integer;
  v_faqs     integer;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not delete categories' using errcode = 'P0001';
  end if;
  select c.slug into v_slug from public.categories c where c.id = p_id;
  if v_slug is null then
    raise exception 'NOT_FOUND: category' using errcode = 'P0001';
  end if;
  select count(*) into v_children from public.categories k where k.parent_id = p_id;
  if v_children > 0 then
    raise exception 'VALIDATION_FAILED: this category has % sub-categories. Move or delete them first.', v_children using errcode = '22023';
  end if;
  select count(*) into v_products from public.product_categories pc join public.products p on p.id = pc.product_id
   where pc.category_id = p_id and p.deleted_at is null;
  if v_products > 0 then
    raise exception 'VALIDATION_FAILED: % product(s) use this category. Remove them from it first, or archive the category instead.', v_products using errcode = '22023';
  end if;
  select count(*) into v_faqs from public.faqs f where f.category_id = p_id;
  if v_faqs > 0 then
    raise exception 'VALIDATION_FAILED: this category has % FAQ(s). Delete them first, or archive the category instead.', v_faqs using errcode = '22023';
  end if;
  delete from public.categories c where c.id = p_id;
  perform private.catalog_audit('category.delete', 'categories', p_id, jsonb_build_object('slug', v_slug));
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

-- 3g. Safe delete of a collection: blocked while it has products (the alias collections are blocked by the trigger).
create or replace function public.admin_collection_delete(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_slug     text;
  v_products integer;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not delete collections' using errcode = 'P0001';
  end if;
  select c.slug into v_slug from public.collections c where c.id = p_id;
  if v_slug is null then
    raise exception 'NOT_FOUND: collection' using errcode = 'P0001';
  end if;
  select count(*) into v_products from public.collection_products cp join public.products p on p.id = cp.product_id
   where cp.collection_id = p_id and p.deleted_at is null;
  if v_products > 0 then
    raise exception 'VALIDATION_FAILED: % product(s) are in this collection. Remove them first, or archive the collection instead.', v_products using errcode = '22023';
  end if;
  delete from public.collections c where c.id = p_id;
  perform private.catalog_audit('collection.delete', 'collections', p_id, jsonb_build_object('slug', v_slug));
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

-- 3h. Reorder / re-parent the items of ONE menu (at most two levels).
-- p_items = [{"id": "...", "parent_id": null|"...", "sort_order": 3}, ...]
create or replace function public.admin_navigation_items_reorder(p_menu_id uuid, p_items jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e         jsonb;
  v_has_key boolean;
  v_parent  uuid;
  v_rows    integer;
  v_total   integer := 0;
begin
  if not public.has_permission('content.manage') then
    raise exception 'FORBIDDEN: you may not change menus' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.navigation_menus m where m.id = p_menu_id) then
    raise exception 'NOT_FOUND: menu' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 500 then
    raise exception 'VALIDATION_FAILED: send between 1 and 500 items' using errcode = '22023';
  end if;
  for e in select value from jsonb_array_elements(p_items) loop
    v_has_key := e ? 'parent_id';
    v_parent  := case when v_has_key then nullif(e ->> 'parent_id', '')::uuid else null end;
    update public.navigation_items i
       set sort_order = coalesce((e ->> 'sort_order')::integer, i.sort_order),
           parent_id  = case when v_has_key then v_parent else i.parent_id end
     where i.id = (e ->> 'id')::uuid and i.menu_id = p_menu_id;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'NOT_FOUND: menu item' using errcode = 'P0001';
    end if;
    v_total := v_total + 1;
  end loop;
  -- every parent must be a top-level item of the same menu (at most two levels; this also rules out loops)
  if exists (
    select 1
    from public.navigation_items c
    join public.navigation_items p on p.id = c.parent_id
    where c.menu_id = p_menu_id and (p.parent_id is not null or p.menu_id <> p_menu_id)
  ) then
    raise exception 'VALIDATION_FAILED: menu items allow at most two levels' using errcode = '22023';
  end if;
  return v_total;
end;
$$;

-- Browser callers must be signed in (the functions check the permission themselves). Nothing for anon.
revoke all on function private.catalog_audit(text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admin_catalog_usage() from public, anon;
revoke all on function public.admin_categories_reorder(jsonb) from public, anon;
revoke all on function public.admin_collections_reorder(jsonb) from public, anon;
revoke all on function public.admin_category_products_set(uuid, uuid[]) from public, anon;
revoke all on function public.admin_collection_products_set(uuid, uuid[]) from public, anon;
revoke all on function public.admin_category_delete(uuid) from public, anon;
revoke all on function public.admin_collection_delete(uuid) from public, anon;
revoke all on function public.admin_navigation_items_reorder(uuid, jsonb) from public, anon;
grant execute on function public.admin_catalog_usage() to authenticated;
grant execute on function public.admin_categories_reorder(jsonb) to authenticated;
grant execute on function public.admin_collections_reorder(jsonb) to authenticated;
grant execute on function public.admin_category_products_set(uuid, uuid[]) to authenticated;
grant execute on function public.admin_collection_products_set(uuid, uuid[]) to authenticated;
grant execute on function public.admin_category_delete(uuid) to authenticated;
grant execute on function public.admin_collection_delete(uuid) to authenticated;
grant execute on function public.admin_navigation_items_reorder(uuid, jsonb) to authenticated;

-- END OF FILE
