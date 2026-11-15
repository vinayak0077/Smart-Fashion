-- @path: supabase/tests/db/t21_seo_reads.sql
-- Smart Fashion | Phase 9 | test 21: SEO public reads (migration 20261111001600)
-- HOW TO RUN: Supabase dashboard -> SQL Editor -> paste this whole file -> Run.
-- EXPECTED: an "error" that says  ALL n CHECKS PASSED  (on purpose: the error undoes all test data).
-- Any other message names the check that failed. Test rows use the slug prefix zz-seo-t21 and is_demo = true.
create or replace function pg_temp.ck(ok boolean, label text) returns void language plpgsql as $f$
begin
  if ok is distinct from true then raise exception 'CHECK FAILED: %', label; end if;
end;
$f$;

do $$
declare
  n int := 0;
  t timestamptz := now();
  v_tax uuid; v_cat uuid; v_pub uuid; v_color uuid; v_var uuid;
  r jsonb; k text; bad text[] := array['id','status','deleted_at','version','is_demo','base_price_minor','created_by','author_id','on_hand','reserved'];
  c int;
begin
  insert into public.tax_classes (code, name, rate_bp, is_demo) values ('zz_seo_t21', 'SEO test', 500, true) returning id into v_tax;

  insert into public.products (slug, name, short_description, description_md, status, base_price_minor, sale_price_minor, sale_start, sale_end, tax_class_id, is_demo)
    values ('zz-seo-t21-pub', 'SEO Published', 'short', '**bold** text', 'published', 129900, 99900, t - interval '1 day', t + interval '1 day', v_tax, true) returning id into v_pub;
  insert into public.products (slug, name, status, base_price_minor, is_demo) values ('zz-seo-t21-draft', 'SEO Draft', 'draft', 1000, true);
  insert into public.products (slug, name, status, base_price_minor, tax_class_id, is_demo) values ('zz-seo-t21-arch', 'SEO Archived', 'archived', 1000, v_tax, true);
  insert into public.products (slug, name, status, publish_at, base_price_minor, tax_class_id, is_demo)
    values ('zz-seo-t21-future', 'SEO Future', 'published', t + interval '7 days', 1000, v_tax, true);
  insert into public.products (slug, name, status, base_price_minor, tax_class_id, deleted_at, is_demo)
    values ('zz-seo-t21-del', 'SEO Deleted', 'published', 1000, v_tax, t, true);

  insert into public.product_colors (product_id, slug, name, is_demo) values (v_pub, 'black', 'Black', true) returning id into v_color;
  insert into public.product_variants (product_id, color_id, sku, size, is_demo) values (v_pub, v_color, 'ZZ-SEO-T21-M', 'M', true) returning id into v_var;
  insert into public.product_images (product_id, color_id, path_480, path_960, path_1600, width, height, alt_text, sort_order, is_demo)
    values (v_pub, v_color, 'a/480.webp', 'a/960.webp', 'a/1600.webp', 960, 1200, 'Front view', 0, true);

  insert into public.categories (slug, name, is_demo) values ('zz-seo-t21-cat', 'SEO Cat', true) returning id into v_cat;
  insert into public.categories (slug, name, is_active, is_demo) values ('zz-seo-t21-cat-off', 'SEO Cat Off', false, true);
  insert into public.product_categories (product_id, category_id, is_demo) values (v_pub, v_cat, true);
  insert into public.collections (slug, name, is_demo) values ('zz-seo-t21-col', 'SEO Col', true);
  insert into public.collections (slug, name, publish_at, is_demo) values ('zz-seo-t21-col-future', 'SEO Col Future', t + interval '7 days', true);
  insert into public.articles (slug, title, excerpt, body_md, status, is_demo) values ('zz-seo-t21-art', 'SEO Article', 'sum', 'body', 'published', true);
  insert into public.articles (slug, title, status, is_demo) values ('zz-seo-t21-art-draft', 'SEO Article Draft', 'draft', true);
  insert into public.articles (slug, title, status, publish_at, is_demo) values ('zz-seo-t21-art-future', 'SEO Article Future', 'published', t + interval '7 days', true);
  insert into public.content_pages (slug, title, body_md, status, is_demo) values ('zz-seo-t21-page', 'SEO Page', 'text', 'published', true);
  insert into public.content_pages (slug, title, status, is_demo) values ('zz-seo-t21-page-draft', 'SEO Page Draft', 'draft', true);

  -- stock: a trigger may already have made an inventory row; update it, else insert one
  update public.inventory set on_hand = 5, reserved = 0 where variant_id = v_var;
  if not found then insert into public.inventory (variant_id, on_hand, reserved) values (v_var, 5, 0); end if;

  -- everything below runs as a visitor (the public key)
  execute 'set local role anon';

  r := public.seo_page_data('product', 'zz-seo-t21-pub');
  n := n + 1; perform pg_temp.ck(r is not null, n || ' published product is returned to anon');
  n := n + 1; perform pg_temp.ck((r->>'price_minor')::bigint = 99900, n || ' price is the effective sale price');
  n := n + 1; perform pg_temp.ck((r->>'in_stock')::boolean, n || ' in_stock is true with stock');
  n := n + 1; perform pg_temp.ck(r->>'category_slug' = 'zz-seo-t21-cat', n || ' category is included');
  n := n + 1; perform pg_temp.ck(jsonb_array_length(r->'images') = 1 and r->'images'->0->>'path' = 'a/960.webp' and r->'images'->0->>'alt' = 'Front view', n || ' picture path and alt text');
  foreach k in array bad loop
    n := n + 1; perform pg_temp.ck(not (r ? k), n || ' product answer has no private field ' || k);
  end loop;

  n := n + 1; perform pg_temp.ck(public.seo_page_data('product', 'zz-seo-t21-draft') is null, n || ' draft product hidden');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('product', 'zz-seo-t21-arch') is null, n || ' archived product hidden');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('product', 'zz-seo-t21-future') is null, n || ' future-scheduled product hidden');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('product', 'zz-seo-t21-del') is null, n || ' deleted product hidden');

  n := n + 1; perform pg_temp.ck(public.seo_page_data('category', 'zz-seo-t21-cat') is not null, n || ' active category returned');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('category', 'zz-seo-t21-cat-off') is null, n || ' inactive category hidden');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('collection', 'zz-seo-t21-col') is not null, n || ' collection returned');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('collection', 'zz-seo-t21-col-future') is null, n || ' future collection hidden');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('article', 'zz-seo-t21-art') is not null, n || ' published article returned');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('article', 'zz-seo-t21-art-draft') is null, n || ' draft article hidden');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('article', 'zz-seo-t21-art-future') is null, n || ' future article hidden');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('page', 'zz-seo-t21-page') is not null, n || ' published page returned');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('page', 'zz-seo-t21-page-draft') is null, n || ' draft page hidden');

  -- bad input answers NULL, never an error or other data
  n := n + 1; perform pg_temp.ck(public.seo_page_data('orders', 'zz-seo-t21-pub') is null, n || ' unknown kind gives NULL');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('product', 'x'' or 1=1 --') is null, n || ' bad slug gives NULL');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('product', null) is null and public.seo_page_data(null, 'a') is null, n || ' NULL input gives NULL');
  n := n + 1; perform pg_temp.ck(public.seo_page_data('product', repeat('a', 300)) is null, n || ' very long slug gives NULL');

  -- sitemap
  select count(*) into c from public.seo_sitemap_urls() s where s.path in
    ('/products/zz-seo-t21-pub', '/category/zz-seo-t21-cat', '/collections/zz-seo-t21-col', '/articles/zz-seo-t21-art', '/pages/zz-seo-t21-page');
  n := n + 1; perform pg_temp.ck(c = 5, n || ' sitemap lists the 5 visible test rows (found ' || c || ')');
  select count(*) into c from public.seo_sitemap_urls() s where s.path like '%zz-seo-t21-%' and
    (s.path like '%draft%' or s.path like '%arch%' or s.path like '%future%' or s.path like '%-del' or s.path like '%cat-off');
  n := n + 1; perform pg_temp.ck(c = 0, n || ' sitemap has no hidden test rows (found ' || c || ')');

  execute 'reset role';

  -- grants: anon and authenticated may run both, and PUBLIC may not hold the right
  n := n + 1; perform pg_temp.ck(has_function_privilege('anon', 'public.seo_page_data(text,text)', 'execute'), n || ' anon can run seo_page_data');
  n := n + 1; perform pg_temp.ck(has_function_privilege('anon', 'public.seo_sitemap_urls()', 'execute'), n || ' anon can run seo_sitemap_urls');
  n := n + 1; perform pg_temp.ck(has_function_privilege('authenticated', 'public.seo_page_data(text,text)', 'execute'), n || ' signed-in can run seo_page_data');

  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', n;
end $$;
-- END OF FILE
