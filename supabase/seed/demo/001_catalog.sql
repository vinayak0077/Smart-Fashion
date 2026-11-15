-- Smart Fashion | Phase 1 step 5 | 001 demo seed: tax class, size guide, categories, collections
-- DEMO DATA ONLY. Every row has is_demo = true. Never run seeds on the production project (D23).
-- HOW TO USE: Supabase > SQL Editor > New query > paste this whole file > Run (DEVELOPMENT project only).
-- Run the demo files in order: 001, 002, 003, 004, 005. Each can be run again safely (existing rows are skipped).
-- The tax rates below are placeholders for testing, NOT tax advice: confirm real GST rates with your accountant (D07).
-- Demo slugs start with "demo-" so nobody mistakes them for real catalog entries.

insert into public.tax_classes (id, code, name, hsn_code, rate_bp, price_threshold_minor, rate_above_threshold_bp, is_active, is_demo)
values ('de000000-0000-4000-8000-000000000001', 'demo_apparel', 'Demo apparel GST (placeholder)', '6203', 500, 100000, 1200, true, true)
on conflict do nothing;

insert into public.size_guides (id, name, description, chart, is_demo)
values (
  'de000000-0000-4000-8000-000000000011',
  'Demo men''s size guide',
  'Demo data. Body measurements in centimetres.',
  '{"unit":"cm","columns":["Size","Chest","Waist","Length"],"rows":[["S","91","76","70"],["M","97","82","72"],["L","104","89","74"],["XL","112","97","76"]]}'::jsonb,
  true
)
on conflict do nothing;

-- Top-level categories first, then their children (the database allows two levels only).
insert into public.categories (id, slug, name, parent_id, description, size_guide_id, sort_order, is_active, is_demo) values
  ('de000000-0000-4000-8000-000000000101', 'demo-shirts',    'Shirts',    null, 'Demo category. Formal and casual shirts.',   'de000000-0000-4000-8000-000000000011', 10, true, true),
  ('de000000-0000-4000-8000-000000000102', 'demo-t-shirts',  'T-Shirts',  null, 'Demo category. Everyday tees and polos.',    'de000000-0000-4000-8000-000000000011', 20, true, true),
  ('de000000-0000-4000-8000-000000000103', 'demo-bottoms',   'Bottoms',   null, 'Demo category. Jeans and trousers.',         'de000000-0000-4000-8000-000000000011', 30, true, true),
  ('de000000-0000-4000-8000-000000000104', 'demo-outerwear', 'Outerwear', null, 'Demo category. Jackets and layers.',         'de000000-0000-4000-8000-000000000011', 40, true, true)
on conflict do nothing;

insert into public.categories (id, slug, name, parent_id, description, size_guide_id, sort_order, is_active, is_demo) values
  ('de000000-0000-4000-8000-000000000111', 'demo-jeans',     'Jeans',     'de000000-0000-4000-8000-000000000103', 'Demo category. Denim in several fits.',   'de000000-0000-4000-8000-000000000011', 10, true, true),
  ('de000000-0000-4000-8000-000000000112', 'demo-trousers',  'Trousers',  'de000000-0000-4000-8000-000000000103', 'Demo category. Chinos and formal trousers.', 'de000000-0000-4000-8000-000000000011', 20, true, true),
  ('de000000-0000-4000-8000-000000000113', 'demo-jackets',   'Jackets',   'de000000-0000-4000-8000-000000000104', 'Demo category. Light jackets and overshirts.', 'de000000-0000-4000-8000-000000000011', 10, true, true)
on conflict do nothing;

insert into public.collections (id, slug, name, description, type, is_active, sort_order, is_demo) values
  ('de000000-0000-4000-8000-000000000201', 'demo-new-arrivals', 'New arrivals', 'Demo collection. Fills itself with the newest products.', 'auto_new',  true, 10, true),
  ('de000000-0000-4000-8000-000000000202', 'demo-sale',         'Sale',         'Demo collection. Fills itself with products on sale.',     'auto_sale', true, 20, true),
  ('de000000-0000-4000-8000-000000000203', 'demo-essentials',   'Essentials',   'Demo collection. Hand-picked wardrobe basics.',            'manual',    true, 30, true)
on conflict do nothing;

-- END OF FILE
