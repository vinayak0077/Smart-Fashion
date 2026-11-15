-- Smart Fashion | Phase 1 step 5 | 004 demo seed: coupons, shipping zones and rates, PIN codes, store settings checkout needs
-- DEMO DATA ONLY. Zones, rates, PIN codes and coupons have is_demo = true. Run any time after 001.
-- HOW TO USE: Supabase > SQL Editor > New query > paste this whole file > Run (DEVELOPMENT project only).
-- Safe to run again (existing rows are skipped; existing settings are NOT overwritten).
-- All charges, thresholds and the PIN codes below are TEST values. Your real shipping charges, COD charge, GST and serviceable
-- PIN codes are entered by you in admin (Phase 8). Do not copy these numbers into production.
-- NOTE: the two settings tables have no is_demo column, so the 3 settings at the bottom are not flagged. Seeds never run on production (D23).

-- 1. shipping zones ------------------------------------------------------------------------------------------------
insert into public.shipping_zones (id, name, states, is_default, is_active, is_demo) values
  ('de000000-0000-4000-8000-000000000401', 'Demo zone: Punjab and nearby', array['Punjab','Haryana','Chandigarh','Delhi'], false, true, true),
  ('de000000-0000-4000-8000-000000000402', 'Demo zone: Rest of India',     array[]::text[],                               false, true, true)
on conflict do nothing;

-- 2. shipping rates (paise): standard everywhere, express only in the nearby zone ----------------------------------
insert into public.shipping_rates (zone_id, method, name, charge_minor, free_above_minor, estimated_min_days, estimated_max_days, is_active, is_demo)
select z.id, v.method, v.name, v.charge_minor, v.free_above_minor, v.min_days, v.max_days, true, true
from (values
  ('Demo zone: Punjab and nearby', 'standard', 'Standard delivery', 4900::bigint,  150000::bigint, 2, 4),
  ('Demo zone: Punjab and nearby', 'express',  'Express delivery',  9900::bigint,  null::bigint,   1, 2),
  ('Demo zone: Rest of India',     'standard', 'Standard delivery', 9900::bigint,  300000::bigint, 4, 7)
) as v(zone_name, method, name, charge_minor, free_above_minor, min_days, max_days)
join public.shipping_zones z on z.name = v.zone_name
on conflict do nothing;

-- 3. serviceable PIN codes (7 real-format codes; Bengaluru has no cash on delivery so that refusal can be tested) ----
insert into public.serviceable_pincodes (pincode, zone_id, city, state, cod_available, is_active, is_demo)
select v.pincode, z.id, v.city, v.state, v.cod, true, true
from (values
  ('141401', 'Demo zone: Punjab and nearby', 'Khanna',     'Punjab',      true),
  ('141001', 'Demo zone: Punjab and nearby', 'Ludhiana',   'Punjab',      true),
  ('160017', 'Demo zone: Punjab and nearby', 'Chandigarh', 'Chandigarh',  true),
  ('110001', 'Demo zone: Punjab and nearby', 'New Delhi',  'Delhi',       true),
  ('400001', 'Demo zone: Rest of India',     'Mumbai',     'Maharashtra', true),
  ('560001', 'Demo zone: Rest of India',     'Bengaluru',  'Karnataka',   false),
  ('600001', 'Demo zone: Rest of India',     'Chennai',    'Tamil Nadu',  true)
) as v(pincode, zone_name, city, state, cod)
join public.shipping_zones z on z.name = v.zone_name
on conflict do nothing;

-- 4. coupons (one of each rule so every branch of quote_cart can be tried by hand) ----------------------------------
insert into public.coupons (code, description, discount_type, discount_value, max_discount_minor, min_order_minor, excludes_discounted_items,
                            first_order_only, starts_at, ends_at, usage_limit_total, usage_limit_per_user, is_active, is_demo)
values
  ('DEMO10',      'Demo: 10% off, up to Rs 500, orders from Rs 1,000',     'percent', 1000,  50000, 100000, false, false, null,                       null,                      null, 1,    true,  true),
  ('DEMOFLAT200', 'Demo: Rs 200 off, orders from Rs 1,500',                'fixed',   20000, null,  150000, false, false, null,                       null,                      null, null, true,  true),
  ('DEMOWELCOME', 'Demo: 15% off a first order only',                      'percent', 1500,  null,  0,      false, true,  null,                       null,                      null, 1,    true,  true),
  ('DEMOFULL20',  'Demo: 20% off, skips items already on sale',            'percent', 2000,  null,  0,      true,  false, null,                       null,                      null, null, true,  true),
  ('DEMOLIMITED', 'Demo: 10% off, only 5 uses in total',                   'percent', 1000,  null,  0,      false, false, null,                       null,                      5,    null, true,  true),
  ('DEMOEXPIRED', 'Demo: already ended (should be refused)',               'percent', 1000,  null,  0,      false, false, now() - interval '30 days', now() - interval '1 day',  null, null, true,  true),
  ('DEMOPAUSED',  'Demo: switched off (should be refused)',                'percent', 1000,  null,  0,      false, false, null,                       null,                      null, null, false, true)
on conflict do nothing;

-- 5. store settings the checkout needs (never overwrites a value you already set) -----------------------------------
insert into public.settings_public (key, value, description) values
  ('cod_charge_minor', '4900'::jsonb,   'DEMO value: cash-on-delivery charge in paise. Set your real value in admin.'),
  ('seller_state',     '"Punjab"'::jsonb, 'DEMO value: state the business is registered in (decides CGST/SGST or IGST). Set your real value in admin.')
on conflict (key) do nothing;

insert into public.settings_private (key, value, description) values
  ('cod_confirmation_hours', '72'::jsonb, 'DEMO value: hours a COD order may wait for staff confirmation.')
on conflict (key) do nothing;

-- END OF FILE
