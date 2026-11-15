-- Smart Fashion | Phase 1 step 5 | 002 demo seed: products, colors, images, sizes (variants), category links, related products
-- DEMO DATA ONLY (is_demo = true). Run AFTER 001_catalog.sql. Safe to run again (existing rows are skipped).
-- HOW TO USE: Supabase > SQL Editor > New query > paste this whole file > Run (DEVELOPMENT project only).
-- Prices are in paise (249900 = Rs 2,499.00). Two products are on sale: the sale window runs from yesterday to 30 days
-- after the day you run this file, so run it again after that time (delete the demo products first) to refresh the dates.
-- Image paths are PLACEHOLDERS ("demo/..."): no picture files exist at those paths yet. Real photos come from you (see PROGRESS.md).

-- 1. products ------------------------------------------------------------------------------------------------------
insert into public.products (id, slug, name, short_description, description_md, status, base_price_minor, sale_price_minor, sale_start, sale_end,
                             tax_class_id, fit, fabric, care, size_guide_id, is_demo)
select v.id::uuid, v.slug, v.name, v.short_description, v.description_md, 'published', v.base_price_minor, v.sale_price_minor,
       case when v.sale_price_minor is null then null else now() - interval '1 day' end,
       case when v.sale_price_minor is null then null else now() + interval '30 days' end,
       'de000000-0000-4000-8000-000000000001'::uuid, v.fit, v.fabric, v.care,
       'de000000-0000-4000-8000-000000000011'::uuid, true
from (values
  ('de000000-0000-4000-8000-000000000301', 'demo-slim-fit-indigo-jeans', 'Slim Fit Indigo Jeans',
   'Demo product. Slim-fit stretch denim.',
   E'**Demo product.** Slim-fit jeans in washed indigo stretch denim.\n\n- Mid rise\n- Five pockets',
   249900::bigint, 199900::bigint, 'Slim', '98% cotton, 2% elastane', 'Machine wash cold, wash inside out'),
  ('de000000-0000-4000-8000-000000000302', 'demo-straight-fit-black-jeans', 'Straight Fit Black Jeans',
   'Demo product. Straight-leg black denim.',
   E'**Demo product.** Straight-fit jeans in solid black denim.',
   229900::bigint, null, 'Straight', '100% cotton denim', 'Machine wash cold'),
  ('de000000-0000-4000-8000-000000000303', 'demo-oxford-shirt', 'Classic Oxford Shirt',
   'Demo product. Button-down oxford shirt.',
   E'**Demo product.** A classic button-down shirt in soft oxford cotton.',
   179900::bigint, null, 'Regular', '100% cotton oxford', 'Machine wash warm, iron on medium'),
  ('de000000-0000-4000-8000-000000000304', 'demo-linen-casual-shirt', 'Linen Casual Shirt',
   'Demo product. Breathable linen blend shirt.',
   E'**Demo product.** Light linen-blend shirt for warm days.',
   149900::bigint, 119900::bigint, 'Relaxed', '60% linen, 40% cotton', 'Hand wash or gentle machine cycle'),
  ('de000000-0000-4000-8000-000000000305', 'demo-cotton-crew-tee', 'Cotton Crew Tee',
   'Demo product. Everyday crew-neck t-shirt.',
   E'**Demo product.** Soft combed-cotton crew-neck tee.',
   69900::bigint, null, 'Regular', '100% combed cotton', 'Machine wash cold'),
  ('de000000-0000-4000-8000-000000000306', 'demo-stretch-chinos', 'Stretch Chinos',
   'Demo product. Tapered stretch chinos.',
   E'**Demo product.** Tapered chinos with a little stretch for comfort.',
   199900::bigint, null, 'Tapered', '97% cotton, 3% elastane', 'Machine wash cold'),
  ('de000000-0000-4000-8000-000000000307', 'demo-denim-overshirt', 'Denim Overshirt Jacket',
   'Demo product. Light denim overshirt.',
   E'**Demo product.** A light denim overshirt that works as a jacket.',
   299900::bigint, null, 'Relaxed', '100% cotton denim', 'Machine wash cold')
) as v(id, slug, name, short_description, description_md, base_price_minor, sale_price_minor, fit, fabric, care)
on conflict do nothing;

-- 2. colors --------------------------------------------------------------------------------------------------------
insert into public.product_colors (id, product_id, slug, name, swatch_hex, sort_order, is_demo)
select md5('demo-color-' || v.pslug || '-' || v.cslug)::uuid, p.id, v.cslug, v.cname, v.hex, v.sort_order, true
from (values
  ('demo-slim-fit-indigo-jeans',     'indigo', 'Indigo', '#1F3A5F', 0),
  ('demo-slim-fit-indigo-jeans',     'black',  'Black',  '#111111', 1),
  ('demo-straight-fit-black-jeans',  'black',  'Black',  '#111111', 0),
  ('demo-oxford-shirt',              'white',  'White',  '#F5F5F5', 0),
  ('demo-oxford-shirt',              'sky',    'Sky blue', '#9CC3E6', 1),
  ('demo-linen-casual-shirt',        'sand',   'Sand',   '#D8C8A8', 0),
  ('demo-linen-casual-shirt',        'olive',  'Olive',  '#6B7044', 1),
  ('demo-cotton-crew-tee',           'white',  'White',  '#F5F5F5', 0),
  ('demo-cotton-crew-tee',           'black',  'Black',  '#111111', 1),
  ('demo-cotton-crew-tee',           'navy',   'Navy',   '#1B2A49', 2),
  ('demo-stretch-chinos',            'khaki',  'Khaki',  '#B59F78', 0),
  ('demo-stretch-chinos',            'olive',  'Olive',  '#6B7044', 1),
  ('demo-denim-overshirt',           'indigo', 'Indigo', '#1F3A5F', 0)
) as v(pslug, cslug, cname, hex, sort_order)
join public.products p on p.slug = v.pslug
on conflict do nothing;

-- 3. images (two placeholder pictures per color) -------------------------------------------------------------------
insert into public.product_images (id, product_id, color_id, path_480, path_960, path_1600, width, height, alt_text, sort_order, is_demo)
select md5('demo-image-' || p.slug || '-' || c.slug || '-' || g.n)::uuid, p.id, c.id,
       'demo/' || p.slug || '/' || c.slug || '-' || g.n || '-480.webp',
       'demo/' || p.slug || '/' || c.slug || '-' || g.n || '-960.webp',
       'demo/' || p.slug || '/' || c.slug || '-' || g.n || '-1600.webp',
       1600, 2000,
       'Demo picture ' || g.n || ': ' || p.name || ' in ' || c.name,
       g.n - 1, true
from public.product_colors c
join public.products p on p.id = c.product_id
cross join generate_series(1, 2) as g(n)
where p.is_demo and c.is_demo
on conflict do nothing;

-- 4. sizes (variants): jeans, trousers 30-36 waist; shirts, tees, jacket S-XL ---------------------------------------
insert into public.product_variants (id, product_id, color_id, sku, size, sort_order, is_demo)
select md5('demo-variant-' || p.slug || '-' || c.slug || '-' || s.size)::uuid, p.id, c.id,
       'DEMO-' || upper(substr(md5(p.slug), 1, 6)) || '-' || upper(c.slug) || '-' || s.size,
       s.size, s.ord, true
from public.product_colors c
join public.products p on p.id = c.product_id
join (values
  ('demo-slim-fit-indigo-jeans',    array['30','32','34','36']),
  ('demo-straight-fit-black-jeans', array['30','32','34','36']),
  ('demo-oxford-shirt',             array['S','M','L','XL']),
  ('demo-linen-casual-shirt',       array['S','M','L','XL']),
  ('demo-cotton-crew-tee',          array['S','M','L','XL']),
  ('demo-stretch-chinos',           array['30','32','34','36']),
  ('demo-denim-overshirt',          array['S','M','L','XL'])
) as sz(pslug, sizes) on sz.pslug = p.slug
cross join lateral unnest(sz.sizes) with ordinality as s(size, ord)
where p.is_demo and c.is_demo
on conflict do nothing;

-- 5. category links, hand-picked collection, related products -------------------------------------------------------
insert into public.product_categories (product_id, category_id, is_demo)
select p.id, c.id, true
from (values
  ('demo-slim-fit-indigo-jeans',    'demo-jeans'),
  ('demo-straight-fit-black-jeans', 'demo-jeans'),
  ('demo-oxford-shirt',             'demo-shirts'),
  ('demo-linen-casual-shirt',       'demo-shirts'),
  ('demo-cotton-crew-tee',          'demo-t-shirts'),
  ('demo-stretch-chinos',           'demo-trousers'),
  ('demo-denim-overshirt',          'demo-jackets')
) as v(pslug, cslug)
join public.products p on p.slug = v.pslug
join public.categories c on c.slug = v.cslug
on conflict do nothing;

insert into public.collection_products (collection_id, product_id, sort_order, is_demo)
select col.id, p.id, v.sort_order, true
from (values
  ('demo-oxford-shirt',             1),
  ('demo-cotton-crew-tee',          2),
  ('demo-stretch-chinos',           3),
  ('demo-straight-fit-black-jeans', 4)
) as v(pslug, sort_order)
join public.products p on p.slug = v.pslug
join public.collections col on col.slug = 'demo-essentials'
on conflict do nothing;

insert into public.related_products (product_id, related_product_id, sort_order, is_demo)
select a.id, b.id, v.sort_order, true
from (values
  ('demo-slim-fit-indigo-jeans',    'demo-cotton-crew-tee',          1),
  ('demo-slim-fit-indigo-jeans',    'demo-oxford-shirt',             2),
  ('demo-straight-fit-black-jeans', 'demo-oxford-shirt',             1),
  ('demo-oxford-shirt',             'demo-stretch-chinos',           1),
  ('demo-linen-casual-shirt',       'demo-stretch-chinos',           1),
  ('demo-cotton-crew-tee',          'demo-denim-overshirt',          1),
  ('demo-stretch-chinos',           'demo-oxford-shirt',             1),
  ('demo-denim-overshirt',          'demo-cotton-crew-tee',          1)
) as v(pslug, rslug, sort_order)
join public.products a on a.slug = v.pslug
join public.products b on b.slug = v.rslug
on conflict do nothing;

-- END OF FILE
