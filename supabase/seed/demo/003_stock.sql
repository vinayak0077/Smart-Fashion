-- Smart Fashion | Phase 1 step 5 | 003 demo seed: stock levels and the matching "initial" stock movements
-- DEMO DATA ONLY (is_demo = true). Run AFTER 002_products.sql. Safe to run again: variants that already have a stock row are skipped,
-- and the "initial" movement is written only for rows created by this run, so the stock history always explains the number.
-- HOW TO USE: Supabase > SQL Editor > New query > paste this whole file > Run (DEVELOPMENT project only).
-- Stock is deliberately mixed so the storefront shows every state: most sizes have plenty (20), some are LOW (3),
-- and a few are SOLD OUT (0). The pattern is fixed (based on the SKU), so every run gives the same result.

with new_rows as (
  insert into public.inventory (variant_id, on_hand, reserved, low_stock_threshold, is_demo)
  select v.id,
         case (abs(hashtext(v.sku)) % 10)
           when 0 then 0      -- sold out
           when 1 then 3      -- low stock
           when 2 then 3      -- low stock
           else 20            -- plenty
         end,
         0, 5, true
  from public.product_variants v
  where v.is_demo
  on conflict (variant_id) do nothing
  returning variant_id, on_hand
)
insert into public.inventory_movements (variant_id, delta, reason, note, is_demo)
select variant_id, on_hand, 'initial', 'Demo seed: opening stock', true
from new_rows
where on_hand > 0;

-- END OF FILE
