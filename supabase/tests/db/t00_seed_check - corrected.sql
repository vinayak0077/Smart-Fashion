-- Smart Fashion | Phase 1 step 6 | 007 database test t00: is the demo seed sound?
-- Run this AFTER demo files 001 to 005 (and after the migrations). It changes nothing: it only reads data and asks quote_cart for prices.
-- HOW TO USE: Supabase > SQL Editor > New query > paste this whole file > Run (DEVELOPMENT project only).
-- EXPECTED RESULT: a RED error that starts with "ALL <n> CHECKS PASSED". That error is on purpose: it also undoes the small rate-limit records
-- that quote_cart writes while it works. If the message starts with "FAILED", copy the WHOLE message to Claude and do not edit the SQL.
-- NOTE: the "sale is running" check fails once 30 days have passed since you ran 002_products.sql. That is not a bug: see the note in that file.

create or replace function pg_temp.sf_ok(p_ok boolean, p_label text)
returns integer language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FAILED: %', p_label; end if;
  return 1;
end $$;

do $$
declare
  n       integer := 0;
  v_jeans uuid;
  v_tee   uuid;
  q       jsonb;
  rec     record;
begin
  -- ---------- the seed is complete ----------
  n := n + pg_temp.sf_ok((select count(*) from public.products where slug like 'demo-%' and is_demo and status = 'published' and deleted_at is null) = 7, '7 published demo products');
  n := n + pg_temp.sf_ok((select count(*) from public.categories where slug like 'demo-%' and is_demo) = 7, '7 demo categories');
  n := n + pg_temp.sf_ok((select count(*) from public.categories where slug like 'demo-%' and parent_id is not null) = 3, '3 demo sub-categories have a parent');
  n := n + pg_temp.sf_ok((select count(*) from public.collections where slug like 'demo-%' and is_demo) = 3, '3 demo collections');
  n := n + pg_temp.sf_ok((select count(*) from public.coupons where upper(code) like 'DEMO%' and is_demo) = 7, '7 demo coupons');
  n := n + pg_temp.sf_ok((select count(*) from public.serviceable_pincodes where is_demo) >= 7, 'at least 7 demo PIN codes');
  n := n + pg_temp.sf_ok((select count(*) from public.articles where slug like 'demo-%' and is_demo and status = 'published') = 3, '3 published demo articles');
  n := n + pg_temp.sf_ok((select count(*) from public.articles where slug like 'demo-%' and is_demo and status = 'draft') = 1, '1 draft demo article (for the visitors-cannot-see-drafts test)');
  n := n + pg_temp.sf_ok((select count(*) from public.content_pages where slug like 'demo-%' and is_demo and kind = 'policy') = 3, '3 demo policy pages');
  n := n + pg_temp.sf_ok((select count(*) from public.navigation_items i join public.navigation_menus m on m.id = i.menu_id where m.key = 'header' and i.is_demo) = 4, '4 demo header links');
  n := n + pg_temp.sf_ok((select count(*) from public.navigation_items i join public.navigation_menus m on m.id = i.menu_id where m.key = 'footer' and i.is_demo) = 3, '3 demo footer links');

  -- ---------- nothing demo is missing its demo flag ----------
  n := n + pg_temp.sf_ok(
    (select count(*) from public.products where slug like 'demo-%' and not is_demo)
  + (select count(*) from public.categories where slug like 'demo-%' and not is_demo)
  + (select count(*) from public.collections where slug like 'demo-%' and not is_demo)
  + (select count(*) from public.articles where slug like 'demo-%' and not is_demo)
  + (select count(*) from public.content_pages where slug like 'demo-%' and not is_demo)
  + (select count(*) from public.coupons where upper(code) like 'DEMO%' and not is_demo) = 0,
    'every demo-looking row has is_demo = true');
  n := n + pg_temp.sf_ok(
    (select count(*) from public.product_colors c join public.products p on p.id = c.product_id where p.is_demo and not c.is_demo)
  + (select count(*) from public.product_variants v join public.products p on p.id = v.product_id where p.is_demo and not v.is_demo)
  + (select count(*) from public.product_images i join public.products p on p.id = i.product_id where p.is_demo and not i.is_demo)
  + (select count(*) from public.inventory i join public.product_variants v on v.id = i.variant_id where v.is_demo and not i.is_demo) = 0,
    'colors, sizes, images and stock of demo products are all flagged demo');

  -- ---------- every demo product is complete ----------
  n := n + pg_temp.sf_ok(not exists (select 1 from public.products p where p.is_demo and p.tax_class_id is null), 'every demo product has a tax class');
  n := n + pg_temp.sf_ok(not exists (select 1 from public.products p where p.is_demo and not exists (select 1 from public.product_colors c where c.product_id = p.id)), 'every demo product has a color');
  n := n + pg_temp.sf_ok(not exists (select 1 from public.product_colors c where c.is_demo and not exists (select 1 from public.product_images i where i.color_id = c.id)), 'every demo color has a picture');
  n := n + pg_temp.sf_ok(not exists (select 1 from public.product_colors c where c.is_demo and not exists (select 1 from public.product_variants v where v.color_id = c.id)), 'every demo color has sizes');
  n := n + pg_temp.sf_ok(not exists (select 1 from public.product_images i where i.is_demo and length(btrim(i.alt_text)) = 0), 'every demo picture has alt text');
  n := n + pg_temp.sf_ok((select count(*) from public.products where is_demo and sale_price_minor is not null and sale_start <= now() and now() < sale_end) = 2, 'two demo products have a sale running now');
  n := n + pg_temp.sf_ok(not exists (select 1 from public.products where is_demo and sale_price_minor is not null and sale_price_minor >= base_price_minor), 'sale prices are below normal prices');

  -- ---------- stock ----------
  n := n + pg_temp.sf_ok(not exists (select 1 from public.product_variants v where v.is_demo and not exists (select 1 from public.inventory i where i.variant_id = v.id)), 'every demo size has a stock row');
  n := n + pg_temp.sf_ok(not exists (select 1 from public.inventory where reserved > on_hand or on_hand < 0 or reserved < 0), 'stock is never negative');
  n := n + pg_temp.sf_ok(exists (select 1 from public.inventory i where i.is_demo and i.on_hand = 0), 'demo has a sold-out size');
  n := n + pg_temp.sf_ok(exists (select 1 from public.inventory i where i.is_demo and i.on_hand between 1 and i.low_stock_threshold), 'demo has a low-stock size');
  n := n + pg_temp.sf_ok(exists (select 1 from public.inventory i where i.is_demo and i.on_hand > i.low_stock_threshold), 'demo has a well-stocked size');
  n := n + pg_temp.sf_ok(not exists (
      select 1 from public.inventory i
      where i.is_demo and i.reserved = 0
        and not exists (select 1 from public.inventory_movements m where m.variant_id = i.variant_id and m.reason <> 'initial')
        and coalesce((select sum(m.delta) from public.inventory_movements m where m.variant_id = i.variant_id), 0) <> i.on_hand),
    'untouched demo stock matches its stock history');

  -- ---------- shipping and coupons ----------
  n := n + pg_temp.sf_ok(not exists (select 1 from public.serviceable_pincodes sp where sp.is_demo and not exists (select 1 from public.shipping_rates r where r.zone_id = sp.zone_id and r.method = 'standard' and r.is_active)), 'every demo PIN code has a standard rate');
  n := n + pg_temp.sf_ok((select count(*) from public.serviceable_pincodes where is_demo and not cod_available) = 1, 'exactly one demo PIN code refuses cash on delivery');
  n := n + pg_temp.sf_ok((select ends_at < now() from public.coupons where upper(code) = 'DEMOEXPIRED'), 'the expired demo coupon has ended');
  n := n + pg_temp.sf_ok((select not is_active from public.coupons where upper(code) = 'DEMOPAUSED'), 'the paused demo coupon is switched off');
  n := n + pg_temp.sf_ok(exists (select 1 from public.settings_public where key = 'cod_charge_minor') and exists (select 1 from public.settings_public where key = 'seller_state'), 'checkout settings exist');

  -- ---------- real prices from quote_cart ----------
  select v.id into v_jeans from public.product_variants v join public.products p on p.id = v.product_id join public.inventory i on i.variant_id = v.id
   where p.slug = 'demo-slim-fit-indigo-jeans' and i.on_hand - i.reserved >= 3 order by v.sku limit 1;
  select v.id into v_tee from public.product_variants v join public.products p on p.id = v.product_id join public.inventory i on i.variant_id = v.id
   where p.slug = 'demo-cotton-crew-tee' and i.on_hand - i.reserved >= 3 order by v.sku limit 1;
  n := n + pg_temp.sf_ok(v_jeans is not null and v_tee is not null, 'demo jeans and tee each have a size with at least 3 in stock');

  -- 1 pair of sale jeans + 1 tee, Khanna, online
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_jeans, 'quantity', 1), jsonb_build_object('variant_id', v_tee, 'quantity', 1)),
                         null, '141401', 'standard', 'online');
  n := n + pg_temp.sf_ok(jsonb_array_length(q -> 'lines') = 2, 'quote has two lines');
  n := n + pg_temp.sf_ok((q #>> '{lines,0,unit_price_minor}')::bigint = 199900, 'sale price applies to the sale jeans');
  n := n + pg_temp.sf_ok((q #>> '{lines,0,compare_at_minor}')::bigint = 249900, 'crossed-out price is the normal price');
  n := n + pg_temp.sf_ok((q #>> '{lines,1,unit_price_minor}')::bigint = 69900, 'tee is at its normal price');
  n := n + pg_temp.sf_ok(q -> 'setup_issues' = '[]'::jsonb, 'no store setup is missing');
  n := n + pg_temp.sf_ok(q #>> '{lines,0,issues}' = '[]' and q #>> '{lines,1,issues}' = '[]', 'no line has a stock problem');
  n := n + pg_temp.sf_ok((q ->> 'subtotal_minor')::bigint = 269800, 'subtotal = 1,998.00 + 699.00');
  n := n + pg_temp.sf_ok((select sum((l ->> 'line_subtotal_minor')::bigint) from jsonb_array_elements(q -> 'lines') l) = (q ->> 'subtotal_minor')::bigint, 'line totals add up to the subtotal');
  n := n + pg_temp.sf_ok((q #>> '{shipping,serviceable}')::boolean and (q #>> '{shipping,charge_minor}')::bigint = 0, 'shipping is free above the Punjab threshold');
  n := n + pg_temp.sf_ok((q ->> 'total_minor')::bigint = 269800, 'total with free shipping');
  n := n + pg_temp.sf_ok((q ->> 'place_of_supply') = 'Punjab', 'place of supply is Punjab');
  n := n + pg_temp.sf_ok(not exists (select 1 from jsonb_array_elements(q #> '{tax,breakup}') b where b ->> 'igst_minor' is not null or (b ->> 'cgst_minor')::bigint + (b ->> 'sgst_minor')::bigint <> (b ->> 'tax_minor')::bigint),
                         'same state: tax splits into CGST + SGST');

  -- 1 tee only: pays shipping
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_tee, 'quantity', 1)), null, '141401', 'standard', 'online');
  n := n + pg_temp.sf_ok((q #>> '{shipping,charge_minor}')::bigint = 4900 and (q ->> 'total_minor')::bigint = 74800, 'one tee: 699.00 + 49.00 shipping');
  n := n + pg_temp.sf_ok((q #>> '{tax,total_minor}')::bigint = (select sum((b ->> 'tax_minor')::bigint) from jsonb_array_elements(q #> '{tax,breakup}') b), 'tax total equals its breakup');

  -- cash on delivery
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_tee, 'quantity', 1)), null, '141401', 'standard', 'cod');
  n := n + pg_temp.sf_ok((q ->> 'cod_charge_minor')::bigint = 4900 and (q ->> 'total_minor')::bigint = 79700, 'cash on delivery adds the 49.00 charge');
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_tee, 'quantity', 1)), null, '560001', 'standard', 'cod');
  n := n + pg_temp.sf_ok(not (q #>> '{shipping,serviceable}')::boolean and q #>> '{shipping,reason}' = 'cod_not_available', 'no cash on delivery at the Bengaluru PIN');

  -- another state: IGST
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_tee, 'quantity', 1)), null, '560001', 'standard', 'online');
  n := n + pg_temp.sf_ok(q ->> 'place_of_supply' = 'Karnataka' and not exists (select 1 from jsonb_array_elements(q #> '{tax,breakup}') b where b ->> 'igst_minor' is null or b ->> 'cgst_minor' is not null),
                         'other state: tax is IGST only');

  -- coupon DEMO10 on the jeans + tee cart: 10% of 2,698.00
  q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_jeans, 'quantity', 1), jsonb_build_object('variant_id', v_tee, 'quantity', 1)),
                         'DEMO10', '141401', 'standard', 'online');
  n := n + pg_temp.sf_ok((q ->> 'discount_total_minor')::bigint = 26980, 'DEMO10 gives 10% off 2,698.00');
  n := n + pg_temp.sf_ok((select sum((l ->> 'line_discount_minor')::bigint) from jsonb_array_elements(q -> 'lines') l) = (q ->> 'discount_total_minor')::bigint, 'line discounts add up to the discount');
  n := n + pg_temp.sf_ok((q ->> 'total_minor')::bigint = (q ->> 'subtotal_minor')::bigint - (q ->> 'discount_total_minor')::bigint + (q #>> '{shipping,charge_minor}')::bigint + (q ->> 'cod_charge_minor')::bigint,
                         'total = subtotal - discount + shipping + COD charge');

  -- coupons that must be refused
  for rec in select code from (values ('DEMOEXPIRED'), ('DEMOPAUSED'), ('NOSUCHCODE')) as t(code) loop
    q := public.quote_cart(jsonb_build_array(jsonb_build_object('variant_id', v_tee, 'quantity', 1)), rec.code, '141401', 'standard', 'online');
    n := n + pg_temp.sf_ok((q #>> '{coupon,error_code}') is not null and (q ->> 'discount_total_minor')::bigint = 0, rec.code || ' is refused and gives no discount');
  end loop;

  raise exception 'ALL % CHECKS PASSED (nothing was changed).', n;
end $$;

-- END OF FILE
