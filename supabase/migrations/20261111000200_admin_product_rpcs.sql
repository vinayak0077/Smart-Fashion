-- @path: supabase/migrations/20261111000200_admin_product_rpcs.sql
-- Smart Fashion | Phase 8-B | products: safe database functions for the admin product pages (PLAN_P8_products 011).
-- Every function checks the caller with has_permission('catalog.manage') itself, then does its whole job in ONE transaction:
-- any error undoes everything (all or nothing). Errors start with a code: VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, CONFLICT_VERSION.
-- Functions here:
--   admin_product_save(payload)               create or update a product with colours, variants, images, categories, collections,
--                                             related products and FAQs; version check (D35)
--   admin_product_duplicate(id)               copy as a draft (stock 0, new SKUs, same image files)
--   admin_product_set_status(id, status, v)   publish / draft / archive / restore
--   admin_product_delete(id, v)               hard delete when nothing refers to it, soft delete otherwise; refused with order history
--   admin_products_bulk(ids, action, params)  publish, draft, archive, restore, delete, category, collection, price and sale changes
-- CSV import commit is a separate file (20261111000300_admin_product_import.sql).
-- Stock: a NEW variant may get an opening quantity (inventory row + one 'initial' ledger row). Existing stock is never changed here;
-- stock changes belong to the Inventory module.
-- Safe to re-run. Run it in the Supabase SQL Editor (development project first).

-- ---------------------------------------------------------------------------
-- Small helpers (private: not callable by the browser)
-- ---------------------------------------------------------------------------
create or replace function private.jsonb_uuid_array(p jsonb)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(x::uuid), '{}'::uuid[])
  from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) as x;
$$;

-- True when a variant is part of history (ordered, held in a reservation, or has any stock ledger row): it must be kept, not erased.
create or replace function private.variant_has_history(p_variant_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.order_items oi where oi.variant_id = p_variant_id)
      or exists (select 1 from public.inventory_movements m where m.variant_id = p_variant_id)
      or exists (select 1 from public.stock_reservations r where r.variant_id = p_variant_id);
$$;

-- Of these image paths, the ones no product image row uses any more (safe to delete from storage).
create or replace function private.orphan_image_paths(p_paths text[])
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(distinct t.p), '{}'::text[])
  from unnest(p_paths) as t(p)
  where t.p is not null
    and not exists (
      select 1 from public.product_images i
      where i.path_480 = t.p or i.path_960 = t.p or i.path_1600 = t.p
    );
$$;

-- A product can be published only with a tax class and at least one active variant.
create or replace function private.assert_publishable(p_product_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_name text;
  v_tax  uuid;
begin
  select p.name, p.tax_class_id into v_name, v_tax from public.products p where p.id = p_product_id;
  if v_tax is null then
    raise exception 'VALIDATION_FAILED: choose a tax class before publishing "%"', v_name using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.product_variants v
    where v.product_id = p_product_id and v.is_active and v.deleted_at is null
  ) then
    raise exception 'VALIDATION_FAILED: add at least one size and colour (variant) before publishing "%"', v_name using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- admin_product_save(payload) -> { id, version, updated_at, created, removed_image_paths, variants: [{sku, id}] }
-- payload = {
--   id?, expected_version? (required with id),
--   product: { slug, name, short_description, description_md, status, publish_at, base_price_minor, sale_price_minor,
--              sale_start, sale_end, tax_class_id, fit, fabric, care, size_guide_id, meta_title, meta_description },
--   colors?:       [{ slug, name, swatch_hex, sort_order }],
--   variants?:     [{ id?, color_slug, size, sku, price_override_minor, weight_grams, sort_order, is_active,
--                     opening_stock? (new variants only), low_stock_threshold? (new variants only) }],
--   images?:       [{ id?, color_slug?, path_480, path_960, path_1600, width, height, alt_text, sort_order }],
--   category_ids?: [uuid], collection_ids?: [uuid] (manual collections only), related_ids?: [uuid],
--   faqs?:         [{ question, answer_md, is_published? }]
-- }
-- A section that is missing from the payload is left as it is. A section that is present REPLACES what is stored.
-- "colors" and "variants" go together. Variants that are no longer listed are erased if nothing refers to them, otherwise
-- they are retired (soft delete, SKU renamed so it can be used again).
-- ---------------------------------------------------------------------------
create or replace function public.admin_product_save(p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_prod      jsonb := p_payload -> 'product';
  v_rec       public.products;
  v_id        uuid := nullif(p_payload ->> 'id', '')::uuid;
  v_expected  integer := nullif(p_payload ->> 'expected_version', '')::integer;
  v_created   boolean := false;
  v_version   integer;
  v_updated   timestamptz;
  v_status    text;
  v_elem      jsonb;
  v_n         integer;
  v_color_id  uuid;
  v_vid       uuid;
  v_iid       uuid;
  v_qty       integer;
  v_keep      uuid[];
  v_slugs     text[];
  v_removed   text[] := '{}';
  v_old       record;
  v_vars      jsonb := '[]'::jsonb;
  v_ids       uuid[];
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not change products' using errcode = 'P0001';
  end if;
  if v_prod is null or jsonb_typeof(v_prod) <> 'object' then
    raise exception 'VALIDATION_FAILED: product details are missing' using errcode = '22023';
  end if;

  v_rec := jsonb_populate_record(null::public.products, v_prod);
  v_rec.slug := nullif(btrim(v_rec.slug), '');
  v_rec.name := nullif(btrim(v_rec.name), '');
  v_status := coalesce(v_rec.status, 'draft');
  if v_rec.name is null then
    raise exception 'VALIDATION_FAILED: the product needs a name' using errcode = '22023';
  end if;
  if v_rec.slug is null then
    raise exception 'VALIDATION_FAILED: the product needs an address (slug)' using errcode = '22023';
  end if;
  if v_rec.base_price_minor is null then
    raise exception 'VALIDATION_FAILED: the product needs a price' using errcode = '22023';
  end if;
  if v_status not in ('draft', 'published', 'archived') then
    raise exception 'VALIDATION_FAILED: status must be draft, published or archived' using errcode = '22023';
  end if;
  if v_status = 'published' and v_rec.tax_class_id is null then
    raise exception 'VALIDATION_FAILED: choose a tax class before publishing' using errcode = '22023';
  end if;
  if exists (select 1 from public.products x where x.slug = v_rec.slug and x.id is distinct from v_id) then
    raise exception 'VALIDATION_FAILED: the address (slug) "%" is already used by another product', v_rec.slug using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.products (
      slug, name, short_description, description_md, status, publish_at, base_price_minor, sale_price_minor, sale_start, sale_end,
      tax_class_id, fit, fabric, care, size_guide_id, meta_title, meta_description, created_by
    ) values (
      v_rec.slug, v_rec.name, nullif(btrim(v_rec.short_description), ''), nullif(btrim(v_rec.description_md), ''), v_status,
      v_rec.publish_at, v_rec.base_price_minor, v_rec.sale_price_minor, v_rec.sale_start, v_rec.sale_end,
      v_rec.tax_class_id, nullif(btrim(v_rec.fit), ''), nullif(btrim(v_rec.fabric), ''), nullif(btrim(v_rec.care), ''),
      v_rec.size_guide_id, nullif(btrim(v_rec.meta_title), ''), nullif(btrim(v_rec.meta_description), ''), (select auth.uid())
    )
    returning id, version, updated_at into v_id, v_version, v_updated;
    v_created := true;
  else
    if v_expected is null then
      raise exception 'VALIDATION_FAILED: the version of the product is missing' using errcode = '22023';
    end if;
    update public.products p set
      slug = v_rec.slug, name = v_rec.name,
      short_description = nullif(btrim(v_rec.short_description), ''), description_md = nullif(btrim(v_rec.description_md), ''),
      status = v_status, publish_at = v_rec.publish_at, base_price_minor = v_rec.base_price_minor,
      sale_price_minor = v_rec.sale_price_minor, sale_start = v_rec.sale_start, sale_end = v_rec.sale_end,
      tax_class_id = v_rec.tax_class_id, fit = nullif(btrim(v_rec.fit), ''), fabric = nullif(btrim(v_rec.fabric), ''),
      care = nullif(btrim(v_rec.care), ''), size_guide_id = v_rec.size_guide_id,
      meta_title = nullif(btrim(v_rec.meta_title), ''), meta_description = nullif(btrim(v_rec.meta_description), '')
    where p.id = v_id and p.version = v_expected and p.deleted_at is null
    returning p.version, p.updated_at into v_version, v_updated;
    if not found then
      if exists (select 1 from public.products x where x.id = v_id and x.deleted_at is null) then
        raise exception 'CONFLICT_VERSION: someone else changed this product. Reload it and try again.' using errcode = 'P0001';
      end if;
      raise exception 'NOT_FOUND: product' using errcode = 'P0001';
    end if;
  end if;

  -- ===== colours and variants =====
  if p_payload ? 'variants' then
    if jsonb_typeof(p_payload -> 'variants') <> 'array' or jsonb_typeof(coalesce(p_payload -> 'colors', '[]'::jsonb)) <> 'array' then
      raise exception 'VALIDATION_FAILED: colors and variants must be lists' using errcode = '22023';
    end if;
    if jsonb_array_length(p_payload -> 'variants') > 300 then
      raise exception 'VALIDATION_FAILED: a product can have at most 300 variants' using errcode = '22023';
    end if;

    -- (a) retire or erase variants that are no longer listed
    select coalesce(array_agg((e ->> 'id')::uuid), '{}'::uuid[]) into v_keep
    from jsonb_array_elements(p_payload -> 'variants') as e where nullif(e ->> 'id', '') is not null;
    for v_old in
      select v.id from public.product_variants v
      where v.product_id = v_id and v.deleted_at is null and not (v.id = any(v_keep))
    loop
      if private.variant_has_history(v_old.id) then
        update public.product_variants v
           set deleted_at = now(), is_active = false, sku = v.sku || '~del~' || left(v.id::text, 8)
         where v.id = v_old.id;
      else
        delete from public.product_variants v where v.id = v_old.id;
      end if;
    end loop;

    -- (b) colours: add or update the listed ones
    select coalesce(array_agg(e ->> 'slug'), '{}'::text[]) into v_slugs
    from jsonb_array_elements(coalesce(p_payload -> 'colors', '[]'::jsonb)) as e;
    for v_elem, v_n in select e, n from jsonb_array_elements(coalesce(p_payload -> 'colors', '[]'::jsonb)) with ordinality as t(e, n) loop
      if nullif(btrim(v_elem ->> 'slug'), '') is null or nullif(btrim(v_elem ->> 'name'), '') is null then
        raise exception 'VALIDATION_FAILED: every colour needs a name and an address (slug)' using errcode = '22023';
      end if;
      insert into public.product_colors (product_id, slug, name, swatch_hex, sort_order, is_active)
      values (v_id, btrim(v_elem ->> 'slug'), btrim(v_elem ->> 'name'), nullif(v_elem ->> 'swatch_hex', ''),
              coalesce(nullif(v_elem ->> 'sort_order', '')::integer, v_n - 1), true)
      on conflict (product_id, slug) do update
        set name = excluded.name, swatch_hex = excluded.swatch_hex, sort_order = excluded.sort_order, is_active = true;
    end loop;

    -- (c) variants: update or add
    for v_elem, v_n in select e, n from jsonb_array_elements(p_payload -> 'variants') with ordinality as t(e, n) loop
      select c.id into v_color_id from public.product_colors c
       where c.product_id = v_id and c.slug = btrim(coalesce(v_elem ->> 'color_slug', ''));
      if v_color_id is null then
        raise exception 'VALIDATION_FAILED: variant % uses a colour that is not in the colour list', v_n using errcode = '22023';
      end if;
      if nullif(btrim(v_elem ->> 'sku'), '') is null or nullif(btrim(v_elem ->> 'size'), '') is null then
        raise exception 'VALIDATION_FAILED: variant % needs a size and a SKU', v_n using errcode = '22023';
      end if;
      v_vid := nullif(v_elem ->> 'id', '')::uuid;
      if exists (select 1 from public.product_variants x where x.sku = btrim(v_elem ->> 'sku') and x.id is distinct from v_vid) then
        raise exception 'VALIDATION_FAILED: the SKU "%" is already used by another variant', btrim(v_elem ->> 'sku') using errcode = '22023';
      end if;
      if v_vid is not null then
        update public.product_variants v set
          color_id = v_color_id, sku = btrim(v_elem ->> 'sku'), size = btrim(v_elem ->> 'size'),
          price_override_minor = nullif(v_elem ->> 'price_override_minor', '')::bigint,
          weight_grams = nullif(v_elem ->> 'weight_grams', '')::integer,
          sort_order = coalesce(nullif(v_elem ->> 'sort_order', '')::integer, v_n - 1),
          is_active = coalesce(nullif(v_elem ->> 'is_active', '')::boolean, true), deleted_at = null
        where v.id = v_vid and v.product_id = v_id;
        if not found then
          raise exception 'NOT_FOUND: variant % does not belong to this product', v_n using errcode = 'P0001';
        end if;
      else
        insert into public.product_variants (product_id, color_id, sku, size, price_override_minor, weight_grams, sort_order, is_active)
        values (v_id, v_color_id, btrim(v_elem ->> 'sku'), btrim(v_elem ->> 'size'),
                nullif(v_elem ->> 'price_override_minor', '')::bigint, nullif(v_elem ->> 'weight_grams', '')::integer,
                coalesce(nullif(v_elem ->> 'sort_order', '')::integer, v_n - 1),
                coalesce(nullif(v_elem ->> 'is_active', '')::boolean, true))
        returning id into v_vid;
        v_qty := coalesce(nullif(v_elem ->> 'opening_stock', '')::integer, 0);
        if v_qty < 0 then
          raise exception 'VALIDATION_FAILED: variant % cannot have negative stock', v_n using errcode = '22023';
        end if;
        insert into public.inventory (variant_id, on_hand, low_stock_threshold)
        values (v_vid, v_qty, coalesce(nullif(v_elem ->> 'low_stock_threshold', '')::integer, 5));
        if v_qty > 0 then
          insert into public.inventory_movements (variant_id, delta, reason, reference_type, reference_id, note, actor_id)
          values (v_vid, v_qty, 'initial', 'product', v_id, 'opening stock from the product form', (select auth.uid()));
        end if;
      end if;
      v_vars := v_vars || jsonb_build_object('sku', btrim(v_elem ->> 'sku'), 'id', v_vid);
    end loop;
  end if;

  -- ===== images =====
  if p_payload ? 'images' then
    if jsonb_typeof(p_payload -> 'images') <> 'array' or jsonb_array_length(p_payload -> 'images') > 12 then
      raise exception 'VALIDATION_FAILED: a product can have at most 12 pictures' using errcode = '22023';
    end if;
    select coalesce(array_agg((e ->> 'id')::uuid), '{}'::uuid[]) into v_keep
    from jsonb_array_elements(p_payload -> 'images') as e where nullif(e ->> 'id', '') is not null;
    select coalesce(array_agg(x), '{}'::text[]) into v_removed from (
      select i.path_480 as x from public.product_images i where i.product_id = v_id and not (i.id = any(v_keep))
      union all select i.path_960 from public.product_images i where i.product_id = v_id and not (i.id = any(v_keep))
      union all select i.path_1600 from public.product_images i where i.product_id = v_id and not (i.id = any(v_keep))
    ) s;
    delete from public.product_images i where i.product_id = v_id and not (i.id = any(v_keep));

    for v_elem, v_n in select e, n from jsonb_array_elements(p_payload -> 'images') with ordinality as t(e, n) loop
      v_color_id := null;
      if nullif(btrim(coalesce(v_elem ->> 'color_slug', '')), '') is not null then
        select c.id into v_color_id from public.product_colors c
         where c.product_id = v_id and c.slug = btrim(v_elem ->> 'color_slug');
        if v_color_id is null then
          raise exception 'VALIDATION_FAILED: picture % uses a colour that is not in the colour list', v_n using errcode = '22023';
        end if;
      end if;
      if nullif(btrim(coalesce(v_elem ->> 'alt_text', '')), '') is null then
        raise exception 'VALIDATION_FAILED: picture % needs a description (alt text)', v_n using errcode = '22023';
      end if;
      v_iid := nullif(v_elem ->> 'id', '')::uuid;
      if v_iid is not null then
        select i.path_480, i.path_960, i.path_1600 into v_old from public.product_images i where i.id = v_iid and i.product_id = v_id;
        if not found then
          raise exception 'NOT_FOUND: picture % does not belong to this product', v_n using errcode = 'P0001';
        end if;
        v_removed := v_removed || array[v_old.path_480, v_old.path_960, v_old.path_1600];
        update public.product_images i set
          color_id = v_color_id, path_480 = v_elem ->> 'path_480', path_960 = v_elem ->> 'path_960', path_1600 = v_elem ->> 'path_1600',
          width = (v_elem ->> 'width')::integer, height = (v_elem ->> 'height')::integer, alt_text = btrim(v_elem ->> 'alt_text'),
          sort_order = coalesce(nullif(v_elem ->> 'sort_order', '')::integer, v_n - 1)
        where i.id = v_iid;
      else
        insert into public.product_images (product_id, color_id, path_480, path_960, path_1600, width, height, alt_text, sort_order)
        values (v_id, v_color_id, v_elem ->> 'path_480', v_elem ->> 'path_960', v_elem ->> 'path_1600',
                (v_elem ->> 'width')::integer, (v_elem ->> 'height')::integer, btrim(v_elem ->> 'alt_text'),
                coalesce(nullif(v_elem ->> 'sort_order', '')::integer, v_n - 1));
      end if;
    end loop;
  end if;

  -- (d) colours that are no longer listed: erase when no variant ever used them, otherwise just hide them
  if p_payload ? 'variants' then
    for v_old in
      select c.id from public.product_colors c where c.product_id = v_id and not (c.slug = any(v_slugs))
    loop
      if exists (select 1 from public.product_variants v where v.color_id = v_old.id) then
        update public.product_colors c set is_active = false where c.id = v_old.id;
      else
        delete from public.product_colors c where c.id = v_old.id;
      end if;
    end loop;
  end if;

  -- ===== categories, collections, related products, FAQs =====
  if p_payload ? 'category_ids' then
    v_ids := private.jsonb_uuid_array(p_payload -> 'category_ids');
    delete from public.product_categories pc where pc.product_id = v_id and pc.category_id <> all(v_ids);
    insert into public.product_categories (product_id, category_id)
    select v_id, c.id from public.categories c where c.id = any(v_ids) and c.deleted_at is null
    on conflict do nothing;
  end if;

  if p_payload ? 'collection_ids' then
    v_ids := private.jsonb_uuid_array(p_payload -> 'collection_ids');
    delete from public.collection_products cp using public.collections c
     where cp.collection_id = c.id and c.type = 'manual' and cp.product_id = v_id and cp.collection_id <> all(v_ids);
    insert into public.collection_products (collection_id, product_id, sort_order)
    select c.id, v_id, coalesce((select max(x.sort_order) + 1 from public.collection_products x where x.collection_id = c.id), 0)
    from public.collections c where c.id = any(v_ids) and c.type = 'manual' and c.deleted_at is null
    on conflict do nothing;
  end if;

  if p_payload ? 'related_ids' then
    v_ids := private.jsonb_uuid_array(p_payload -> 'related_ids');
    delete from public.related_products rp where rp.product_id = v_id and rp.related_product_id <> all(v_ids);
    insert into public.related_products (product_id, related_product_id, sort_order)
    select v_id, t.rid, t.n - 1
    from unnest(v_ids) with ordinality as t(rid, n)
    where t.rid <> v_id and exists (select 1 from public.products p where p.id = t.rid and p.deleted_at is null)
    on conflict (product_id, related_product_id) do update set sort_order = excluded.sort_order;
  end if;

  if p_payload ? 'faqs' then
    delete from public.faqs f where f.product_id = v_id;
    for v_elem, v_n in select e, n from jsonb_array_elements(coalesce(p_payload -> 'faqs', '[]'::jsonb)) with ordinality as t(e, n) loop
      if nullif(btrim(coalesce(v_elem ->> 'question', '')), '') is null or nullif(btrim(coalesce(v_elem ->> 'answer_md', '')), '') is null then
        raise exception 'VALIDATION_FAILED: FAQ % needs a question and an answer', v_n using errcode = '22023';
      end if;
      insert into public.faqs (scope, product_id, question, answer_md, sort_order, is_published)
      values ('product', v_id, btrim(v_elem ->> 'question'), btrim(v_elem ->> 'answer_md'), v_n - 1,
              coalesce(nullif(v_elem ->> 'is_published', '')::boolean, true));
    end loop;
  end if;

  -- A published product needs a tax class and an active variant (checked at the end, after the variants are saved).
  if v_status = 'published' then
    perform private.assert_publishable(v_id);
  end if;

  perform private.catalog_audit(case when v_created then 'product.create' else 'product.update' end, 'products', v_id,
    jsonb_build_object('slug', v_rec.slug, 'status', v_status));

  return jsonb_build_object(
    'id', v_id, 'version', v_version, 'updated_at', v_updated, 'created', v_created,
    'removed_image_paths', to_jsonb(private.orphan_image_paths(v_removed)),
    'variants', v_vars
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- admin_product_duplicate(id) -> { id, slug }   a draft copy: stock 0, new SKUs, the same image files, same links
-- ---------------------------------------------------------------------------
create or replace function public.admin_product_duplicate(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_src   public.products;
  v_new   uuid;
  v_slug  text;
  v_base  text;
  v_name  text;
  v_n     integer := 1;
  v_var   record;
  v_sku   text;
  v_k     integer;
  v_cmap  jsonb := '{}'::jsonb;
  v_col   record;
  v_cid   uuid;
  v_vid   uuid;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not change products' using errcode = 'P0001';
  end if;
  select * into v_src from public.products p where p.id = p_id and p.deleted_at is null;
  if not found then
    raise exception 'NOT_FOUND: product' using errcode = 'P0001';
  end if;

  v_base := left(v_src.slug, 180) || '-copy';
  v_slug := v_base;
  while exists (select 1 from public.products x where x.slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;
  v_name := left(v_src.name, 190) || ' (copy)';

  insert into public.products (
    slug, name, short_description, description_md, status, publish_at, base_price_minor, sale_price_minor, sale_start, sale_end,
    tax_class_id, fit, fabric, care, size_guide_id, meta_title, meta_description, created_by
  ) values (
    v_slug, v_name, v_src.short_description, v_src.description_md, 'draft', null, v_src.base_price_minor, v_src.sale_price_minor,
    v_src.sale_start, v_src.sale_end, v_src.tax_class_id, v_src.fit, v_src.fabric, v_src.care, v_src.size_guide_id,
    v_src.meta_title, v_src.meta_description, (select auth.uid())
  ) returning id into v_new;

  for v_col in select c.id, c.slug, c.name, c.swatch_hex, c.sort_order, c.is_active from public.product_colors c where c.product_id = p_id loop
    insert into public.product_colors (product_id, slug, name, swatch_hex, sort_order, is_active)
    values (v_new, v_col.slug, v_col.name, v_col.swatch_hex, v_col.sort_order, v_col.is_active) returning id into v_cid;
    v_cmap := v_cmap || jsonb_build_object(v_col.id::text, v_cid);
  end loop;

  for v_var in
    select v.* from public.product_variants v where v.product_id = p_id and v.deleted_at is null order by v.sort_order, v.created_at
  loop
    v_k := 1;
    v_sku := left(v_var.sku, 80) || '-COPY';
    while exists (select 1 from public.product_variants x where x.sku = v_sku) loop
      v_k := v_k + 1;
      v_sku := left(v_var.sku, 80) || '-COPY' || v_k;
    end loop;
    insert into public.product_variants (product_id, color_id, sku, size, price_override_minor, weight_grams, sort_order, is_active)
    values (v_new, (v_cmap ->> v_var.color_id::text)::uuid, v_sku, v_var.size, v_var.price_override_minor, v_var.weight_grams,
            v_var.sort_order, v_var.is_active)
    returning id into v_vid;
    insert into public.inventory (variant_id, on_hand, low_stock_threshold)
    select v_vid, 0, coalesce((select i.low_stock_threshold from public.inventory i where i.variant_id = v_var.id), 5);
  end loop;

  insert into public.product_images (product_id, color_id, path_480, path_960, path_1600, width, height, alt_text, sort_order)
  select v_new, case when i.color_id is null then null else (v_cmap ->> i.color_id::text)::uuid end,
         i.path_480, i.path_960, i.path_1600, i.width, i.height, i.alt_text, i.sort_order
  from public.product_images i where i.product_id = p_id;

  insert into public.product_categories (product_id, category_id)
  select v_new, pc.category_id from public.product_categories pc where pc.product_id = p_id;
  insert into public.collection_products (collection_id, product_id, sort_order)
  select cp.collection_id, v_new, coalesce((select max(x.sort_order) + 1 from public.collection_products x where x.collection_id = cp.collection_id), 0)
  from public.collection_products cp join public.collections c on c.id = cp.collection_id
  where cp.product_id = p_id and c.type = 'manual';
  insert into public.related_products (product_id, related_product_id, sort_order)
  select v_new, rp.related_product_id, rp.sort_order from public.related_products rp where rp.product_id = p_id;
  insert into public.faqs (scope, product_id, question, answer_md, sort_order, is_published)
  select 'product', v_new, f.question, f.answer_md, f.sort_order, f.is_published from public.faqs f where f.product_id = p_id;

  perform private.catalog_audit('product.duplicate', 'products', v_new, jsonb_build_object('from', p_id, 'slug', v_slug));
  return jsonb_build_object('id', v_new, 'slug', v_slug);
end;
$$;

-- ---------------------------------------------------------------------------
-- admin_product_set_status(id, status, expected_version) -> { id, status, version }
--   archive = 'archived'; restore = 'draft' (a restored product is never published by surprise); publish = 'published'.
-- ---------------------------------------------------------------------------
create or replace function public.admin_product_set_status(p_id uuid, p_status text, p_expected_version integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_version integer;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not change products' using errcode = 'P0001';
  end if;
  if p_status not in ('draft', 'published', 'archived') then
    raise exception 'VALIDATION_FAILED: status must be draft, published or archived' using errcode = '22023';
  end if;
  select p.version into v_version from public.products p where p.id = p_id and p.deleted_at is null for update;
  if not found then
    raise exception 'NOT_FOUND: product' using errcode = 'P0001';
  end if;
  if p_expected_version is not null and p_expected_version <> v_version then
    raise exception 'CONFLICT_VERSION: someone else changed this product. Reload it and try again.' using errcode = 'P0001';
  end if;
  if p_status = 'published' then
    perform private.assert_publishable(p_id);
  end if;
  update public.products p set status = p_status where p.id = p_id returning p.version into v_version;
  perform private.catalog_audit('product.status', 'products', p_id, jsonb_build_object('status', p_status));
  return jsonb_build_object('id', p_id, 'status', p_status, 'version', v_version);
end;
$$;

-- ---------------------------------------------------------------------------
-- admin_product_delete(id, expected_version) -> { id, deleted, mode: 'hard'|'soft', removed_image_paths }
--   Refused when any variant was ever ordered (archive instead).
--   hard = the rows are erased. soft = the product is hidden (deleted_at) and its address is freed; used when the stock ledger
--   or another record still points at it.
-- ---------------------------------------------------------------------------
create or replace function public.admin_product_delete(p_id uuid, p_expected_version integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_slug    text;
  v_version integer;
  v_mode    text := 'hard';
  v_paths   text[];
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not delete products' using errcode = 'P0001';
  end if;
  select p.slug, p.version into v_slug, v_version from public.products p where p.id = p_id and p.deleted_at is null for update;
  if not found then
    raise exception 'NOT_FOUND: product' using errcode = 'P0001';
  end if;
  if p_expected_version is not null and p_expected_version <> v_version then
    raise exception 'CONFLICT_VERSION: someone else changed this product. Reload it and try again.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.order_items oi join public.product_variants v on v.id = oi.variant_id where v.product_id = p_id
  ) then
    raise exception 'VALIDATION_FAILED: this product has order history, so it cannot be deleted. Archive it instead.' using errcode = '22023';
  end if;

  select coalesce(array_agg(x), '{}'::text[]) into v_paths from (
    select i.path_480 as x from public.product_images i where i.product_id = p_id
    union all select i.path_960 from public.product_images i where i.product_id = p_id
    union all select i.path_1600 from public.product_images i where i.product_id = p_id
  ) s;

  begin
    delete from public.products p where p.id = p_id;
  exception when foreign_key_violation then
    v_mode := 'soft';
    update public.products p
       set deleted_at = now(), status = 'archived', slug = left(p.slug, 150) || '-deleted-' || left(p.id::text, 8)
     where p.id = p_id;
    update public.product_variants v
       set is_active = false, deleted_at = coalesce(v.deleted_at, now()),
           sku = case when v.sku like '%~del~%' then v.sku else v.sku || '~del~' || left(v.id::text, 8) end
     where v.product_id = p_id;
  end;

  perform private.catalog_audit('product.delete', 'products', p_id, jsonb_build_object('slug', v_slug, 'mode', v_mode));
  return jsonb_build_object('id', p_id, 'deleted', true, 'mode', v_mode,
    'removed_image_paths', to_jsonb(case when v_mode = 'hard' then private.orphan_image_paths(v_paths) else '{}'::text[] end));
end;
$$;

-- ---------------------------------------------------------------------------
-- admin_products_bulk(ids, action, params) -> { action, updated, removed_image_paths }
--   action: publish | draft | archive | restore | delete | set_category | add_category | remove_category | add_collection
--           | remove_collection | price_change | set_sale | clear_sale
--   params: set_/add_/remove_category { category_id } (set_category = the product ends up in ONLY that category), add_/remove_collection { collection_id } (manual collections),
--           price_change { direction: 'increase'|'decrease', percent } or { direction, amount_minor },
--           set_sale { percent (1-90), sale_start, sale_end }
--   All or nothing: if one product fails, none is changed. At most 200 products per call.
-- ---------------------------------------------------------------------------
create or replace function public.admin_products_bulk(p_ids uuid[], p_action text, p_params jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ids     uuid[];
  v_count   integer;
  v_updated integer := 0;
  v_id      uuid;
  v_res     jsonb;
  v_paths   text[] := '{}';
  v_pct     numeric;
  v_amount  bigint;
  v_dir     text;
  v_start   timestamptz;
  v_end     timestamptz;
  v_bad     text;
  v_target  uuid;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not change products' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_ids from unnest(p_ids) as x;
  if cardinality(v_ids) < 1 or cardinality(v_ids) > 200 then
    raise exception 'VALIDATION_FAILED: choose between 1 and 200 products' using errcode = '22023';
  end if;
  select count(*) into v_count from public.products p where p.id = any(v_ids) and p.deleted_at is null;
  if v_count <> cardinality(v_ids) then
    raise exception 'NOT_FOUND: some of the chosen products no longer exist' using errcode = 'P0001';
  end if;
  p_params := coalesce(p_params, '{}'::jsonb);

  if p_action = 'publish' then
    foreach v_id in array v_ids loop
      perform private.assert_publishable(v_id);
    end loop;
    update public.products p set status = 'published' where p.id = any(v_ids) and p.status <> 'published';
    get diagnostics v_updated = row_count;

  elsif p_action = 'draft' then
    update public.products p set status = 'draft' where p.id = any(v_ids) and p.status <> 'draft';
    get diagnostics v_updated = row_count;

  elsif p_action = 'archive' then
    update public.products p set status = 'archived' where p.id = any(v_ids) and p.status <> 'archived';
    get diagnostics v_updated = row_count;

  elsif p_action = 'restore' then
    update public.products p set status = 'draft' where p.id = any(v_ids) and p.status = 'archived';
    get diagnostics v_updated = row_count;

  elsif p_action = 'delete' then
    foreach v_id in array v_ids loop
      v_res := public.admin_product_delete(v_id, null);
      v_paths := v_paths || array(select jsonb_array_elements_text(v_res -> 'removed_image_paths'));
      v_updated := v_updated + 1;
    end loop;

  elsif p_action = 'set_category' then
    v_target := nullif(p_params ->> 'category_id', '')::uuid;
    if v_target is null or not exists (select 1 from public.categories c where c.id = v_target and c.deleted_at is null) then
      raise exception 'VALIDATION_FAILED: choose a category' using errcode = '22023';
    end if;
    delete from public.product_categories pc where pc.product_id = any(v_ids) and pc.category_id <> v_target;
    insert into public.product_categories (product_id, category_id)
    select x, v_target from unnest(v_ids) as x on conflict do nothing;
    v_updated := cardinality(v_ids);
    update public.products p set updated_at = now() where p.id = any(v_ids);

  elsif p_action in ('add_category', 'remove_category') then
    v_target := nullif(p_params ->> 'category_id', '')::uuid;
    if v_target is null or not exists (select 1 from public.categories c where c.id = v_target and c.deleted_at is null) then
      raise exception 'VALIDATION_FAILED: choose a category' using errcode = '22023';
    end if;
    if p_action = 'add_category' then
      insert into public.product_categories (product_id, category_id)
      select x, v_target from unnest(v_ids) as x on conflict do nothing;
    else
      delete from public.product_categories pc where pc.category_id = v_target and pc.product_id = any(v_ids);
    end if;
    get diagnostics v_updated = row_count;
    -- touch the products so their version changes (open edit pages will see a conflict instead of overwriting)
    update public.products p set updated_at = now() where p.id = any(v_ids);

  elsif p_action in ('add_collection', 'remove_collection') then
    v_target := nullif(p_params ->> 'collection_id', '')::uuid;
    if v_target is null or not exists (
      select 1 from public.collections c where c.id = v_target and c.deleted_at is null and c.type = 'manual'
    ) then
      raise exception 'VALIDATION_FAILED: choose a manual collection' using errcode = '22023';
    end if;
    if p_action = 'add_collection' then
      insert into public.collection_products (collection_id, product_id, sort_order)
      select v_target, t.x, coalesce((select max(cp.sort_order) + 1 from public.collection_products cp where cp.collection_id = v_target), 0) + t.n - 1
      from unnest(v_ids) with ordinality as t(x, n) on conflict do nothing;
    else
      delete from public.collection_products cp where cp.collection_id = v_target and cp.product_id = any(v_ids);
    end if;
    get diagnostics v_updated = row_count;
    update public.products p set updated_at = now() where p.id = any(v_ids);

  elsif p_action = 'price_change' then
    v_dir := p_params ->> 'direction';
    v_pct := nullif(p_params ->> 'percent', '')::numeric;
    v_amount := nullif(p_params ->> 'amount_minor', '')::bigint;
    if v_dir not in ('increase', 'decrease') or ((v_pct is null) = (v_amount is null)) then
      raise exception 'VALIDATION_FAILED: choose increase or decrease and give either a percent or an amount' using errcode = '22023';
    end if;
    if (v_pct is not null and (v_pct <= 0 or v_pct > 500 or (v_dir = 'decrease' and v_pct >= 100))) or (v_amount is not null and v_amount <= 0) then
      raise exception 'VALIDATION_FAILED: the change must be above zero (a decrease must stay below 100 percent)' using errcode = '22023';
    end if;
    select p.name into v_bad from public.products p
     where p.id = any(v_ids) and (
       (case when v_pct is not null
             then round(p.base_price_minor * (case when v_dir = 'increase' then 1 + v_pct / 100 else 1 - v_pct / 100 end))
             else p.base_price_minor + (case when v_dir = 'increase' then v_amount else -v_amount end) end) < 1
       or (p.sale_price_minor is not null and
          (case when v_pct is not null
                then round(p.base_price_minor * (case when v_dir = 'increase' then 1 + v_pct / 100 else 1 - v_pct / 100 end))
                else p.base_price_minor + (case when v_dir = 'increase' then v_amount else -v_amount end) end) <= p.sale_price_minor))
     limit 1;
    if v_bad is not null then
      raise exception 'VALIDATION_FAILED: the new price of "%" would be zero or not above its sale price. Nothing was changed.', v_bad using errcode = '22023';
    end if;
    update public.products p set base_price_minor =
      (case when v_pct is not null
            then round(p.base_price_minor * (case when v_dir = 'increase' then 1 + v_pct / 100 else 1 - v_pct / 100 end))
            else p.base_price_minor + (case when v_dir = 'increase' then v_amount else -v_amount end) end)::bigint
    where p.id = any(v_ids);
    get diagnostics v_updated = row_count;

  elsif p_action = 'set_sale' then
    v_pct := nullif(p_params ->> 'percent', '')::numeric;
    v_start := nullif(p_params ->> 'sale_start', '')::timestamptz;
    v_end := nullif(p_params ->> 'sale_end', '')::timestamptz;
    if v_pct is null or v_pct < 1 or v_pct > 90 or v_start is null or v_end is null or v_end <= v_start then
      raise exception 'VALIDATION_FAILED: give a discount of 1 to 90 percent and a sale window (end after start)' using errcode = '22023';
    end if;
    select p.name into v_bad from public.products p
     where p.id = any(v_ids) and round(p.base_price_minor * (1 - v_pct / 100)) >= p.base_price_minor limit 1;
    if v_bad is not null then
      raise exception 'VALIDATION_FAILED: the price of "%" is too low for that discount. Nothing was changed.', v_bad using errcode = '22023';
    end if;
    update public.products p set
      sale_price_minor = round(p.base_price_minor * (1 - v_pct / 100))::bigint, sale_start = v_start, sale_end = v_end
    where p.id = any(v_ids);
    get diagnostics v_updated = row_count;

  elsif p_action = 'clear_sale' then
    update public.products p set sale_price_minor = null, sale_start = null, sale_end = null
    where p.id = any(v_ids) and p.sale_price_minor is not null;
    get diagnostics v_updated = row_count;

  else
    raise exception 'VALIDATION_FAILED: unknown bulk action' using errcode = '22023';
  end if;

  perform private.catalog_audit('product.bulk', 'products', v_ids[1],
    jsonb_build_object('action', p_action, 'products', cardinality(v_ids), 'updated', v_updated));
  return jsonb_build_object('action', p_action, 'updated', v_updated, 'removed_image_paths', to_jsonb(private.orphan_image_paths(v_paths)));
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may call what: signed-in users only; each function then checks has_permission() itself. Helpers stay private.
-- ---------------------------------------------------------------------------
revoke all on function private.jsonb_uuid_array(jsonb) from public, anon, authenticated;
revoke all on function private.variant_has_history(uuid) from public, anon, authenticated;
revoke all on function private.orphan_image_paths(text[]) from public, anon, authenticated;
revoke all on function private.assert_publishable(uuid) from public, anon, authenticated;
revoke all on function public.admin_product_save(jsonb) from public, anon;
revoke all on function public.admin_product_duplicate(uuid) from public, anon;
revoke all on function public.admin_product_set_status(uuid, text, integer) from public, anon;
revoke all on function public.admin_product_delete(uuid, integer) from public, anon;
revoke all on function public.admin_products_bulk(uuid[], text, jsonb) from public, anon;
grant execute on function public.admin_product_save(jsonb) to authenticated;
grant execute on function public.admin_product_duplicate(uuid) to authenticated;
grant execute on function public.admin_product_set_status(uuid, text, integer) to authenticated;
grant execute on function public.admin_product_delete(uuid, integer) to authenticated;
grant execute on function public.admin_products_bulk(uuid[], text, jsonb) to authenticated;

-- END OF FILE
