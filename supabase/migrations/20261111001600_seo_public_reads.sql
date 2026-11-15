-- @path: supabase/migrations/20261111001600_seo_public_reads.sql
-- Smart Fashion | Phase 9 | SEO public reads (decision P9-a, P9-b)
-- Why: the Netlify Edge Function that puts SEO tags into the page HTML has no signed-in user. It may call
-- exactly TWO read-only functions with the public (anon) key, and nothing else:
--   seo_page_data(kind, slug)  -> one small JSON object for ONE published page, or NULL
--   seo_sitemap_urls()         -> the address list for sitemap.xml
-- Only published, visible rows are ever answered (same visibility rule as storefront_pricing).
-- No ids, status, version, cost, stock counts, author or demo flag is returned.
-- Picture paths are returned as stored; the Edge Function adds the public bucket address.

create or replace function public.seo_page_data(p_kind text, p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(p_slug) > 200 then
    return null;
  end if;

  if p_kind = 'product' then
    select jsonb_build_object(
      'kind', 'product',
      'slug', p.slug,
      'name', p.name,
      'short_description', p.short_description,
      'description_md', p.description_md,
      'meta_title', p.meta_title,
      'meta_description', p.meta_description,
      'price_minor', pr.price_minor,
      'in_stock', exists (
        select 1 from public.product_variants v
        join public.inventory i on i.variant_id = v.id
        where v.product_id = p.id and v.is_active and v.deleted_at is null and (i.on_hand - i.reserved) > 0),
      'rating_avg', p.rating_avg,
      'rating_count', p.rating_count,
      'category_name', cat.name,
      'category_slug', cat.slug,
      'images', coalesce((
        select jsonb_agg(jsonb_build_object('path', im.path_960, 'alt', im.alt_text) order by im.sort_order, im.created_at)
        from (select * from public.product_images x where x.product_id = p.id
              order by x.sort_order, x.created_at limit 5) im), '[]'::jsonb)
    )
    into v_result
    from public.products p
    cross join lateral (
      -- lowest price a shopper can pay: a variant override replaces the sale price (same rule as storefront_variant_prices)
      select least(
        case when p.sale_price_minor is not null and p.sale_start <= now() and now() < p.sale_end
             then p.sale_price_minor else p.base_price_minor end,
        coalesce((select min(v.price_override_minor) from public.product_variants v
                  where v.product_id = p.id and v.is_active and v.deleted_at is null and v.price_override_minor is not null),
                 9223372036854775807)
      ) as price_minor
    ) pr
    left join lateral (
      select c.name, c.slug
      from public.product_categories pc
      join public.categories c on c.id = pc.category_id
      where pc.product_id = p.id and c.is_active and c.deleted_at is null
      order by (c.parent_id is null), c.sort_order, c.name
      limit 1
    ) cat on true
    where p.slug = p_slug and p.status = 'published' and p.deleted_at is null
      and (p.publish_at is null or p.publish_at <= now());

  elsif p_kind = 'category' then
    select jsonb_build_object(
      'kind', 'category', 'slug', c.slug, 'name', c.name,
      'description', c.description, 'image_path', c.image_path)
    into v_result
    from public.categories c
    where c.slug = p_slug and c.is_active and c.deleted_at is null;

  elsif p_kind = 'collection' then
    select jsonb_build_object(
      'kind', 'collection', 'slug', c.slug, 'name', c.name,
      'description', c.description, 'image_path', c.image_path)
    into v_result
    from public.collections c
    where c.slug = p_slug and c.is_active and c.deleted_at is null
      and (c.publish_at is null or c.publish_at <= now());

  elsif p_kind = 'article' then
    select jsonb_build_object(
      'kind', 'article', 'slug', a.slug, 'title', a.title,
      'summary', a.excerpt, 'body_md', a.body_md,
      'cover_image_path', a.cover_image_path, 'cover_alt', a.cover_alt,
      'seo_title', a.seo_title, 'seo_description', a.seo_description,
      'published_at', coalesce(a.publish_at, a.created_at), 'updated_at', a.updated_at)
    into v_result
    from public.articles a
    where a.slug = p_slug and a.status = 'published' and a.deleted_at is null
      and (a.publish_at is null or a.publish_at <= now());

  elsif p_kind = 'page' then
    select jsonb_build_object(
      'kind', 'page', 'slug', g.slug, 'title', g.title, 'body_md', g.body_md,
      'meta_title', g.seo_title, 'meta_description', g.seo_description)
    into v_result
    from public.content_pages g
    where g.slug = p_slug and g.status = 'published' and g.deleted_at is null
      and (g.publish_at is null or g.publish_at <= now());

  else
    return null;
  end if;

  return v_result;   -- NULL when nothing visible matched
end;
$$;

-- Sitemap addresses. At most 5000 per kind keeps the file small (the limit for one sitemap is 50 000).
create or replace function public.seo_sitemap_urls()
returns table (path text, lastmod timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  (select '/products/' || p.slug, p.updated_at from public.products p
    where p.status = 'published' and p.deleted_at is null and (p.publish_at is null or p.publish_at <= now())
    order by p.updated_at desc limit 5000)
  union all
  (select '/category/' || c.slug, c.updated_at from public.categories c
    where c.is_active and c.deleted_at is null order by c.sort_order limit 5000)
  union all
  (select '/collections/' || c.slug, c.updated_at from public.collections c
    where c.is_active and c.deleted_at is null and (c.publish_at is null or c.publish_at <= now())
    order by c.sort_order limit 5000)
  union all
  (select '/articles/' || a.slug, a.updated_at from public.articles a
    where a.status = 'published' and a.deleted_at is null and (a.publish_at is null or a.publish_at <= now())
    order by a.updated_at desc limit 5000)
  union all
  (select '/pages/' || g.slug, g.updated_at from public.content_pages g
    where g.status = 'published' and g.deleted_at is null and (g.publish_at is null or g.publish_at <= now())
    order by g.slug limit 5000);
$$;

-- Defaults grant EXECUTE widely: set it explicitly. The public key may call these two and only these.
revoke all on function public.seo_page_data(text, text) from public;
revoke all on function public.seo_sitemap_urls() from public;
grant execute on function public.seo_page_data(text, text) to anon, authenticated, service_role;
grant execute on function public.seo_sitemap_urls() to anon, authenticated, service_role;

-- END OF FILE
