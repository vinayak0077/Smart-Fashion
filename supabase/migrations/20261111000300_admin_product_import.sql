-- @path: supabase/migrations/20261111000300_admin_product_import.sql
-- Smart Fashion | Phase 8-B | CSV import commit (PLAN_P8_products 032, added).
-- admin_products_import_commit(rows): checks EVERY row against the database, then creates all products or none.
--   * The browser first runs the Edge Function csv-import-validate (checks inside the file), then sends all rows
--     (rowsFromCsv in src/admin/lib/product-csv.js) here.
--   * This function checks what only the database knows: category_slug exists, tax_class code exists, product slug and SKU are not
--     taken, a sale price has both dates, a published product has a tax class. It checks the file rules again (never trust the browser).
--   * If anything is wrong it changes NOTHING and returns { ok: false, errors: [{ row, field, message }] } (first 100 problems).
--   * If everything is fine it creates the products (NEW products only), colours, variants, opening stock (inventory row plus one
--     'initial' ledger row when on_hand > 0) and the category link, then returns { ok: true, products, variants }.
-- Row keys (same as rowsFromCsv): row, product_slug, product_name, category_slug, description, base_price_minor, sale_price_minor,
--   sale_start, sale_end (YYYY-MM-DD, India time), tax_class (code), fit, status, color, size, sku, on_hand.
-- Safe to re-run. Run AFTER 20261111000200_admin_product_rpcs.sql.

create or replace function private.import_add(p_errors jsonb, p_row integer, p_field text, p_message text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_array_length(p_errors) < 100
              then p_errors || jsonb_build_object('row', p_row, 'field', p_field, 'message', p_message)
              else p_errors end;
$$;

create or replace function public.admin_products_import_commit(p_rows jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_errors   jsonb := '[]'::jsonb;
  v_e        jsonb;
  v_n        integer;
  v_row      integer;
  v_slug     text;
  v_status   text;
  v_base     bigint;
  v_sale     bigint;
  v_start    text;
  v_end      text;
  v_tax      text;
  v_color    text;
  v_cslug    text;
  v_size     text;
  v_sku      text;
  v_cat      text;
  v_name     text;
  v_stock    integer;
  v_sig      jsonb;
  v_firsts   jsonb := '{}'::jsonb;
  v_skus     text[] := '{}';
  v_keys     text[] := '{}';
  v_pids     jsonb := '{}'::jsonb;
  v_cids     jsonb := '{}'::jsonb;
  v_pid      uuid;
  v_cid      uuid;
  v_vid      uuid;
  v_catid    uuid;
  v_taxid    uuid;
  v_products integer := 0;
  v_variants integer := 0;
  v_order    jsonb := '{}'::jsonb;
begin
  if not public.has_permission('catalog.manage') then
    raise exception 'FORBIDDEN: you may not import products' using errcode = 'P0001';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) < 1 then
    raise exception 'VALIDATION_FAILED: the import has no rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'VALIDATION_FAILED: at most 2000 rows can be imported at once' using errcode = '22023';
  end if;

  -- ===== PASS 1: check every row, change nothing =====
  for v_e, v_n in select e, n from jsonb_array_elements(p_rows) with ordinality as t(e, n) loop
    v_row    := coalesce(nullif(v_e ->> 'row', '')::integer, v_n::integer + 1);
    v_slug   := btrim(coalesce(v_e ->> 'product_slug', ''));
    v_name   := btrim(coalesce(v_e ->> 'product_name', ''));
    v_cat    := btrim(coalesce(v_e ->> 'category_slug', ''));
    v_status := lower(btrim(coalesce(v_e ->> 'status', 'draft')));
    v_tax    := nullif(btrim(coalesce(v_e ->> 'tax_class', '')), '');
    v_start  := nullif(btrim(coalesce(v_e ->> 'sale_start', '')), '');
    v_end    := nullif(btrim(coalesce(v_e ->> 'sale_end', '')), '');
    v_color  := btrim(coalesce(v_e ->> 'color', ''));
    v_size   := btrim(coalesce(v_e ->> 'size', ''));
    v_sku    := btrim(coalesce(v_e ->> 'sku', ''));
    v_base   := case when coalesce(v_e ->> 'base_price_minor', '') ~ '^[0-9]{1,12}$' then (v_e ->> 'base_price_minor')::bigint end;
    v_sale   := case when coalesce(v_e ->> 'sale_price_minor', '') ~ '^[0-9]{1,12}$' then (v_e ->> 'sale_price_minor')::bigint end;
    v_stock  := case when coalesce(v_e ->> 'on_hand', '') ~ '^[0-9]{1,7}$' then (v_e ->> 'on_hand')::integer end;

    if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug) > 80 then
      v_errors := private.import_add(v_errors, v_row, 'product_slug', 'product_slug must be lowercase letters, digits and single hyphens.');
    end if;
    if v_name = '' or length(v_name) > 150 then
      v_errors := private.import_add(v_errors, v_row, 'product_name', 'product_name is required (maximum 150 characters).');
    end if;
    if v_base is null or v_base <= 0 then
      v_errors := private.import_add(v_errors, v_row, 'base_price', 'base_price must be a price above 0.');
    end if;
    if jsonb_typeof(v_e -> 'sale_price_minor') <> 'null' and (v_e -> 'sale_price_minor') is not null and v_sale is null then
      v_errors := private.import_add(v_errors, v_row, 'sale_price', 'sale_price must be a price above 0.');
    end if;
    if v_sale is not null then
      if v_sale <= 0 or (v_base is not null and v_sale >= v_base) then
        v_errors := private.import_add(v_errors, v_row, 'sale_price', 'sale_price must be above 0 and lower than base_price.');
      end if;
      if v_start is null or v_end is null then
        v_errors := private.import_add(v_errors, v_row, 'sale_start', 'a sale_price needs both sale_start and sale_end.');
      end if;
    end if;
    if v_start is not null and v_start !~ '^\d{4}-\d{2}-\d{2}$' then
      v_errors := private.import_add(v_errors, v_row, 'sale_start', 'sale_start must be a date written YYYY-MM-DD.');
    end if;
    if v_end is not null and v_end !~ '^\d{4}-\d{2}-\d{2}$' then
      v_errors := private.import_add(v_errors, v_row, 'sale_end', 'sale_end must be a date written YYYY-MM-DD.');
    end if;
    if v_start ~ '^\d{4}-\d{2}-\d{2}$' and v_end ~ '^\d{4}-\d{2}-\d{2}$' and v_end < v_start then
      v_errors := private.import_add(v_errors, v_row, 'sale_end', 'sale_end must not be before sale_start.');
    end if;
    if v_status not in ('draft', 'published', 'archived') then
      v_errors := private.import_add(v_errors, v_row, 'status', 'status must be draft, published or archived.');
    end if;
    if v_status = 'published' and v_tax is null then
      v_errors := private.import_add(v_errors, v_row, 'tax_class', 'a published product needs a tax_class.');
    end if;
    if v_color = '' or length(v_color) > 40 or regexp_replace(lower(v_color), '[^a-z0-9]+', '', 'g') = '' then
      v_errors := private.import_add(v_errors, v_row, 'color', 'color is required (letters or digits, maximum 40 characters).');
    end if;
    if v_size = '' or length(v_size) > 20 then
      v_errors := private.import_add(v_errors, v_row, 'size', 'size is required (maximum 20 characters).');
    end if;
    if v_sku !~ '^[A-Za-z0-9._-]{2,40}$' then
      v_errors := private.import_add(v_errors, v_row, 'sku', 'sku must be 2 to 40 letters, digits, dots, underscores or hyphens.');
    end if;
    if v_stock is null then
      v_errors := private.import_add(v_errors, v_row, 'on_hand', 'on_hand must be a whole number, 0 or more.');
    end if;

    -- database checks
    if not exists (select 1 from public.categories c where c.slug = v_cat and c.deleted_at is null) then
      v_errors := private.import_add(v_errors, v_row, 'category_slug', 'There is no category with the address "' || v_cat || '".');
    end if;
    if v_tax is not null and not exists (select 1 from public.tax_classes t where t.code = v_tax and t.is_active) then
      v_errors := private.import_add(v_errors, v_row, 'tax_class', 'There is no active tax class with the code "' || v_tax || '".');
    end if;
    if v_slug <> '' and exists (select 1 from public.products p where p.slug = v_slug) then
      v_errors := private.import_add(v_errors, v_row, 'product_slug', 'A product with the address "' || v_slug || '" already exists. Import creates new products only; change existing ones in the product form.');
    end if;
    if v_sku <> '' and exists (select 1 from public.product_variants x where x.sku = v_sku) then
      v_errors := private.import_add(v_errors, v_row, 'sku', 'The SKU "' || v_sku || '" is already used by another variant.');
    end if;

    -- inside the file
    if v_sku <> '' then
      if lower(v_sku) = any(v_skus) then
        v_errors := private.import_add(v_errors, v_row, 'sku', 'This sku appears twice in the file.');
      end if;
      v_skus := v_skus || lower(v_sku);
    end if;
    v_cslug := regexp_replace(regexp_replace(lower(v_color), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g');
    if (v_slug || '|' || v_cslug || '|' || lower(v_size)) = any(v_keys) then
      v_errors := private.import_add(v_errors, v_row, 'size', 'This colour and size already appear for this product.');
    end if;
    v_keys := v_keys || (v_slug || '|' || v_cslug || '|' || lower(v_size));

    v_sig := jsonb_build_object('name', v_name, 'cat', v_cat, 'base', v_base, 'sale', v_sale, 'start', v_start, 'end', v_end,
                                'tax', v_tax, 'status', v_status);
    if v_firsts ? v_slug then
      if v_firsts -> v_slug <> v_sig then
        v_errors := private.import_add(v_errors, v_row, 'product_slug', 'The rows of one product must agree on name, category, prices, dates, tax class and status.');
      end if;
    else
      v_firsts := v_firsts || jsonb_build_object(v_slug, v_sig);
    end if;
  end loop;

  if jsonb_array_length(v_errors) > 0 then
    return jsonb_build_object('ok', false, 'errors', v_errors, 'products', 0, 'variants', 0);
  end if;

  -- ===== PASS 2: create everything (any error here undoes it all) =====
  for v_e, v_n in select e, n from jsonb_array_elements(p_rows) with ordinality as t(e, n) loop
    v_slug   := btrim(v_e ->> 'product_slug');
    v_color  := btrim(v_e ->> 'color');
    v_cslug  := regexp_replace(regexp_replace(lower(v_color), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g');
    v_stock  := (v_e ->> 'on_hand')::integer;
    v_start  := nullif(btrim(coalesce(v_e ->> 'sale_start', '')), '');
    v_end    := nullif(btrim(coalesce(v_e ->> 'sale_end', '')), '');
    v_sale   := case when coalesce(v_e ->> 'sale_price_minor', '') ~ '^[0-9]{1,12}$' then (v_e ->> 'sale_price_minor')::bigint end;
    v_status := lower(btrim(coalesce(v_e ->> 'status', 'draft')));

    if not (v_pids ? v_slug) then
      select c.id into v_catid from public.categories c where c.slug = btrim(v_e ->> 'category_slug') and c.deleted_at is null;
      select t.id into v_taxid from public.tax_classes t where t.code = nullif(btrim(coalesce(v_e ->> 'tax_class', '')), '');
      insert into public.products (
        slug, name, description_md, status, base_price_minor, sale_price_minor, sale_start, sale_end, tax_class_id, fit, created_by
      ) values (
        v_slug, btrim(v_e ->> 'product_name'), nullif(btrim(coalesce(v_e ->> 'description', '')), ''), v_status,
        (v_e ->> 'base_price_minor')::bigint, v_sale,
        case when v_sale is not null then (v_start || ' 00:00:00+05:30')::timestamptz end,
        case when v_sale is not null then (v_end || ' 23:59:59+05:30')::timestamptz end,
        v_taxid, nullif(btrim(coalesce(v_e ->> 'fit', '')), ''), (select auth.uid())
      ) returning id into v_pid;
      insert into public.product_categories (product_id, category_id) values (v_pid, v_catid);
      v_pids := v_pids || jsonb_build_object(v_slug, v_pid);
      v_order := v_order || jsonb_build_object(v_slug, 0);
      v_products := v_products + 1;
      perform private.catalog_audit('product.import', 'products', v_pid, jsonb_build_object('slug', v_slug));
    end if;
    v_pid := (v_pids ->> v_slug)::uuid;

    if not (v_cids ? (v_slug || '|' || v_cslug)) then
      insert into public.product_colors (product_id, slug, name, sort_order)
      values (v_pid, v_cslug, v_color, (select count(*) from public.product_colors x where x.product_id = v_pid))
      returning id into v_cid;
      v_cids := v_cids || jsonb_build_object(v_slug || '|' || v_cslug, v_cid);
    end if;
    v_cid := (v_cids ->> (v_slug || '|' || v_cslug))::uuid;

    insert into public.product_variants (product_id, color_id, sku, size, sort_order)
    values (v_pid, v_cid, btrim(v_e ->> 'sku'), btrim(v_e ->> 'size'), (v_order ->> v_slug)::integer)
    returning id into v_vid;
    v_order := v_order || jsonb_build_object(v_slug, (v_order ->> v_slug)::integer + 1);
    insert into public.inventory (variant_id, on_hand) values (v_vid, v_stock);
    if v_stock > 0 then
      insert into public.inventory_movements (variant_id, delta, reason, reference_type, reference_id, note, actor_id)
      values (v_vid, v_stock, 'initial', 'product', v_pid, 'opening stock from CSV import', (select auth.uid()));
    end if;
    v_variants := v_variants + 1;
  end loop;

  return jsonb_build_object('ok', true, 'errors', '[]'::jsonb, 'products', v_products, 'variants', v_variants);
end;
$$;

revoke all on function private.import_add(jsonb, integer, text, text) from public, anon, authenticated;
revoke all on function public.admin_products_import_commit(jsonb) from public, anon;
grant execute on function public.admin_products_import_commit(jsonb) to authenticated;

-- END OF FILE
