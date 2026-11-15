-- Smart Fashion | Phase 1 step 5 | 005 demo seed: articles, navigation, homepage sections, banner, announcement bar, content pages, FAQs
-- DEMO DATA ONLY (is_demo = true). Run any time after 001 (the FAQ at the end needs 002 first).
-- HOW TO USE: Supabase > SQL Editor > New query > paste this whole file > Run (DEVELOPMENT project only).
-- Safe to run again (existing rows are skipped).
-- The policy pages below are PLACEHOLDER text so the site has something to show. They are NOT legal advice: you must replace them with
-- your own reviewed policies before launch (PART 4 Phase 9 checks this). No image paths are used, so no alt text is needed.

-- 1. articles ------------------------------------------------------------------------------------------------------
insert into public.articles (id, slug, title, excerpt, body_md, status, publish_at, label, featured_rank, seo_title, seo_description, is_demo) values
  ('de000000-0000-4000-8000-000000000501', 'demo-how-jeans-should-fit', 'How jeans should fit',
   'Demo article. Three quick checks before you buy.',
   E'**Demo article.** Replace with your own writing.\n\n## The waist\nYou should fit two fingers under the waistband.\n\n## The length\nThe hem should rest on your shoe without bunching.\n\n## The thigh\nYou should be able to sit comfortably.',
   'published', now() - interval '3 days', 'EDITORS_PICK', 1, 'How jeans should fit (demo)', 'Demo article about getting the right jeans fit.', true),
  ('de000000-0000-4000-8000-000000000502', 'demo-build-a-capsule-wardrobe', 'Build a capsule wardrobe',
   'Demo article. Ten pieces, many outfits.',
   E'**Demo article.** Replace with your own writing.\n\nStart with a pair of jeans, a white shirt, a plain tee and one jacket. Add colour slowly.',
   'published', now() - interval '10 days', 'TRENDING', 2, 'Build a capsule wardrobe (demo)', 'Demo article about building a small wardrobe.', true),
  ('de000000-0000-4000-8000-000000000503', 'demo-caring-for-denim', 'Caring for denim',
   'Demo article. Wash less, wash cold.',
   E'**Demo article.** Replace with your own writing.\n\nWash inside out, cold, and hang dry to keep the colour.',
   'published', now() - interval '20 days', 'NEW', null, 'Caring for denim (demo)', 'Demo article about washing denim.', true),
  ('de000000-0000-4000-8000-000000000504', 'demo-draft-article', 'A draft article (not public)',
   'Demo article. Stays hidden: used to check that visitors cannot see drafts.',
   E'**Demo draft.** Visitors must never see this.',
   'draft', null, null, null, null, null, true)
on conflict do nothing;

-- 2. navigation ----------------------------------------------------------------------------------------------------
insert into public.navigation_menus (id, key, name, is_demo) values
  ('de000000-0000-4000-8000-000000000601', 'header', 'Header menu (demo)', true),
  ('de000000-0000-4000-8000-000000000602', 'footer', 'Footer menu (demo)', true)
on conflict do nothing;

insert into public.navigation_items (id, menu_id, parent_id, label, link_url, open_in_new, sort_order, is_active, is_demo) values
  ('de000000-0000-4000-8000-000000000611', 'de000000-0000-4000-8000-000000000601', null, 'Shop',        '/shop',       false, 10, true, true),
  ('de000000-0000-4000-8000-000000000612', 'de000000-0000-4000-8000-000000000601', null, 'New arrivals','/collections/demo-new-arrivals', false, 20, true, true),
  ('de000000-0000-4000-8000-000000000613', 'de000000-0000-4000-8000-000000000601', null, 'Sale',        '/collections/demo-sale',         false, 30, true, true),
  ('de000000-0000-4000-8000-000000000614', 'de000000-0000-4000-8000-000000000601', null, 'Journal',     '/articles',   false, 40, true, true),
  ('de000000-0000-4000-8000-000000000621', 'de000000-0000-4000-8000-000000000602', null, 'Shipping and delivery', '/pages/demo-shipping-policy', false, 10, true, true),
  ('de000000-0000-4000-8000-000000000622', 'de000000-0000-4000-8000-000000000602', null, 'Returns and refunds',   '/pages/demo-returns-policy',  false, 20, true, true),
  ('de000000-0000-4000-8000-000000000623', 'de000000-0000-4000-8000-000000000602', null, 'Privacy',               '/pages/demo-privacy-policy',  false, 30, true, true)
on conflict do nothing;

-- 3. homepage sections, banner, announcement bar --------------------------------------------------------------------
insert into public.homepage_sections (id, type, config, sort_order, status, is_demo) values
  ('de000000-0000-4000-8000-000000000701', 'hero',            '{"heading":"Demo: Dress sharp, every day","subheading":"Demo hero text. Replace with your own.","cta_label":"Shop now","cta_url":"/shop"}'::jsonb, 10, 'published', true),
  ('de000000-0000-4000-8000-000000000702', 'collection_row',  '{"collection_slug":"demo-new-arrivals","heading":"New arrivals"}'::jsonb, 20, 'published', true),
  ('de000000-0000-4000-8000-000000000703', 'category_grid',   '{"heading":"Shop by category"}'::jsonb,                                    30, 'published', true),
  ('de000000-0000-4000-8000-000000000704', 'collection_row',  '{"collection_slug":"demo-sale","heading":"On sale"}'::jsonb,               40, 'published', true),
  ('de000000-0000-4000-8000-000000000705', 'articles_row',    '{"heading":"From the journal"}'::jsonb,                                    50, 'published', true)
on conflict do nothing;

insert into public.banners (id, placement, title, link_url, status, sort_order, is_demo) values
  ('de000000-0000-4000-8000-000000000801', 'home_promo', 'Demo banner: sale on now', '/collections/demo-sale', 'published', 10, true)
on conflict do nothing;

insert into public.announcement_bars (id, message, link_url, is_active, sort_order, is_demo) values
  ('de000000-0000-4000-8000-000000000811', 'Demo announcement: free shipping on orders above Rs 1,500 in Punjab', '/shop', true, 10, true)
on conflict do nothing;

-- 4. content pages (placeholder text, replace before launch) ---------------------------------------------------------
insert into public.content_pages (id, slug, kind, title, body_md, status, publish_at, seo_title, seo_description, is_demo) values
  ('de000000-0000-4000-8000-000000000901', 'demo-shipping-policy', 'policy', 'Shipping and delivery (demo)',
   E'**Demo placeholder.** Not a real policy.\n\nWe ship across India. Delivery takes 2 to 7 days depending on your PIN code.',
   'published', now() - interval '1 day', 'Shipping and delivery (demo)', 'Demo placeholder shipping policy.', true),
  ('de000000-0000-4000-8000-000000000902', 'demo-returns-policy', 'policy', 'Returns and refunds (demo)',
   E'**Demo placeholder.** Not a real policy.\n\nYou may ask for a return within the return window shown in the store settings.',
   'published', now() - interval '1 day', 'Returns and refunds (demo)', 'Demo placeholder returns policy.', true),
  ('de000000-0000-4000-8000-000000000903', 'demo-privacy-policy', 'policy', 'Privacy policy (demo)',
   E'**Demo placeholder.** Not a real policy. Replace with a reviewed privacy policy before launch.',
   'published', now() - interval '1 day', 'Privacy policy (demo)', 'Demo placeholder privacy policy.', true),
  ('de000000-0000-4000-8000-000000000904', 'demo-about-us', 'info', 'About us (demo)',
   E'**Demo placeholder.** Tell your brand story here.',
   'published', now() - interval '1 day', 'About us (demo)', 'Demo placeholder about page.', true)
on conflict do nothing;

-- 5. FAQs (one for everyone, one for a category, one for a product) -------------------------------------------------
insert into public.faqs (id, scope, category_id, product_id, question, answer_md, sort_order, is_published, is_demo) values
  ('de000000-0000-4000-8000-000000000a01', 'global', null, null,
   'Demo: How long does delivery take?', 'Demo answer. Usually 2 to 7 days depending on your PIN code.', 10, true, true)
on conflict do nothing;

insert into public.faqs (id, scope, category_id, product_id, question, answer_md, sort_order, is_published, is_demo)
select 'de000000-0000-4000-8000-000000000a02'::uuid, 'category', c.id, null,
       'Demo: Do the jeans shrink?', 'Demo answer. Wash cold and hang dry to keep the fit.', 10, true, true
from public.categories c where c.slug = 'demo-jeans'
on conflict do nothing;

insert into public.faqs (id, scope, category_id, product_id, question, answer_md, sort_order, is_published, is_demo)
select 'de000000-0000-4000-8000-000000000a03'::uuid, 'product', null, p.id,
       'Demo: Is this shirt true to size?', 'Demo answer. Yes, order your usual size.', 10, true, true
from public.products p where p.slug = 'demo-oxford-shirt'
on conflict do nothing;

-- END OF FILE
