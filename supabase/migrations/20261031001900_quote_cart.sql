-- Smart Fashion | Phase 1 step 3 part A | 003 quote_cart (PART 3.4, D07, D09)
-- THE ONLY place prices, discounts, shipping, COD charge and tax are calculated. The browser sends only
-- variant_id + quantity (never prices) and shows what comes back. create_order_tx (part B) will call this again
-- inside its own transaction.
--
-- Order of calculation (D09): effective price -> ONE coupon -> shipping (incl. free-shipping threshold) -> COD charge.
-- Prices include tax (D07); tax is EXTRACTED from the amount paid for each line, it is not added on top.
--   total = subtotal - discount + shipping + COD charge      (the same rule the orders table CHECK enforces)
--
-- RULES CHOSEN HERE (all logged in DECISIONS_LOG P1-19 to P1-27; confirm the business ones):
--  * Price: a variant price_override_minor, when set, IS the price and no product sale applies to that variant.
--    Otherwise the sale price applies while sale_start <= now() < sale_end, else base price.
--  * "unavailable" lines (variant/product hidden, deleted, draft, archived, not found) are listed but cost nothing and
--    show no name/price. Out-of-stock lines are still priced: checkout must refuse any line that has issues.
--  * Stock shown is on_hand - reserved. Reservations that already timed out but are not yet released (the expiry job
--    is part B) still count as reserved.
--  * Shipping and COD charges are NOT taxed here (tax is extracted from goods only). Ask your accountant.
--  * 'price_changed' is never produced here (the browser sends no prices); create_order_tx uses it.
--  * Signed-in callers: customer_id is IGNORED and auth.uid() is used, so nobody can ask about someone else's coupon use.
--    Only service_role / the database owner may pass customer_id.
--  * Coupon guesses are limited to 20 per 10 minutes per user/IP (error_code RATE_LIMITED). Call with POST.
--  * Guests: a coupon with first_order_only is refused (cannot be checked); per-user limits are enforced by create_order_tx
--    using the guest's email (part B).
--
-- Extra fields beyond the CONTRACTS.md Quote shape (additive, safe to ignore): line.available_quantity,
-- shipping.reason, shipping.cod_available, place_of_supply, setup_issues.
-- Errors start with a code ("VALIDATION_FAILED: ...").

create or replace function public.quote_cart(
  items            jsonb,
  coupon_code      text default null,
  pincode          text default null,
  shipping_method  text default null,
  payment_method   text default null,
  customer_id      uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- who is calling
  v_claims   jsonb;
  v_trusted  boolean;
  v_customer uuid;

  -- normalised inputs
  v_coupon_in text := nullif(btrim(coupon_code), '');
  v_pin       text := nullif(btrim(pincode), '');
  v_ship_m    text := coalesce(nullif(lower(btrim(shipping_method)), ''), 'standard');
  v_pay_m     text := coalesce(nullif(lower(btrim(payment_method)), ''), 'online');

  -- one entry per line (parallel arrays, same index)
  n        integer := 0;
  a_vid    uuid[]    := '{}';
  a_name   text[]    := '{}';
  a_color  text[]    := '{}';
  a_size   text[]    := '{}';
  a_unit   bigint[]  := '{}';
  a_cmp    bigint[]  := '{}';
  a_qty    integer[] := '{}';
  a_sub    bigint[]  := '{}';
  a_disc   bigint[]  := '{}';
  a_tax    bigint[]  := '{}';
  a_issues jsonb[]   := '{}';
  a_avail  integer[] := '{}';
  a_bill   boolean[] := '{}';
  a_onsale boolean[] := '{}';
  a_elig   boolean[] := '{}';
  a_tcode  text[]    := '{}';
  a_hsn    text[]    := '{}';
  a_rate   integer[] := '{}';

  r        record;
  rec      record;
  cp       record;
  sp       record;
  rt       record;
  v_elem   jsonb;
  v_found  boolean;
  i        integer;
  idx      integer;

  -- per line working values
  v_public    boolean;
  v_sale_on   boolean;
  v_name      text;
  v_color     text;
  v_size      text;
  v_unit      bigint;
  v_cmp       bigint;
  v_billable  boolean;
  v_onsale    boolean;
  v_avail     integer;
  v_issues    text[];
  v_tcode     text;
  v_hsn       text;
  v_rate      integer;

  -- coupon
  v_cp_found  boolean;
  v_cp_ok     boolean := false;
  v_cp_err    text;
  v_cp_code   text;
  v_elig_sub  bigint := 0;
  v_d         bigint := 0;
  v_alloc     bigint;
  v_rem       bigint;
  v_give      bigint;
  v_coupon    jsonb := null;

  -- totals and the rest
  v_subtotal     bigint := 0;
  v_disc_total   bigint := 0;
  v_goods_after  bigint;
  v_tax_total    bigint := 0;
  v_ship_charge  bigint := 0;
  v_ship_min     integer := 0;
  v_ship_max     integer := 0;
  v_ship_ok      boolean := false;
  v_ship_reason  text;
  v_cod_allowed  boolean;
  v_zone_id      uuid;
  v_dest_state   text;
  v_seller_state text;
  v_split        text;
  v_cod_setting  bigint;
  v_cod          bigint := 0;
  v_setup        text[] := '{}';
  v_breakup      jsonb;
  v_lines        jsonb := '[]'::jsonb;
  v_total        bigint;
begin
  -- ---- who is calling ------------------------------------------------------
  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    v_claims := jsonb_build_object('role', 'anon');
  end;
  v_trusted := (v_claims ->> 'role') = 'service_role'
               or (v_claims is null and session_user in ('postgres', 'supabase_admin'));
  v_customer := case when v_trusted then customer_id else auth.uid() end;

  -- ---- validate inputs -----------------------------------------------------
  if items is null or jsonb_typeof(items) <> 'array' then
    raise exception 'VALIDATION_FAILED: items must be a list' using errcode = '22023';
  end if;
  if jsonb_array_length(items) > 50 then
    raise exception 'VALIDATION_FAILED: at most 50 cart lines' using errcode = '22023';
  end if;
  if v_ship_m not in ('standard', 'express') then
    raise exception 'VALIDATION_FAILED: unknown shipping method' using errcode = '22023';
  end if;
  if v_pay_m not in ('online', 'cod') then
    raise exception 'VALIDATION_FAILED: unknown payment method' using errcode = '22023';
  end if;
  for v_elem in select e from jsonb_array_elements(items) as e loop
    if jsonb_typeof(v_elem) <> 'object'
       or coalesce(v_elem ->> 'variant_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_elem ->> 'quantity', '') !~ '^[0-9]{1,3}$'
       or (v_elem ->> 'quantity')::integer < 1
       or (v_elem ->> 'quantity')::integer > 100 then
      raise exception 'VALIDATION_FAILED: each line needs a variant_id and a quantity from 1 to 100' using errcode = '22023';
    end if;
  end loop;

  -- ---- price every line (same variant twice => one line, quantities added) --
  for r in
    select t.vid, sum(t.qty)::integer as qty, min(t.ord) as ord
    from (
      select (e.value ->> 'variant_id')::uuid as vid, (e.value ->> 'quantity')::integer as qty, e.ord
      from jsonb_array_elements(items) with ordinality as e(value, ord)
    ) t
    group by t.vid
    order by min(t.ord)
  loop
    if r.qty > 100 then
      raise exception 'VALIDATION_FAILED: at most 100 of one item' using errcode = '22023';
    end if;

    select v.is_active as v_active, v.deleted_at as v_deleted, v.size as v_size, v.price_override_minor as v_override,
           p.name as p_name, p.status as p_status, p.publish_at as p_publish, p.deleted_at as p_deleted,
           p.base_price_minor as p_base, p.sale_price_minor as p_sale, p.sale_start as p_sale_start, p.sale_end as p_sale_end,
           p.tax_class_id as p_tax_class_id,
           c.name as c_name, c.is_active as c_active,
           tc.code as tc_code, tc.hsn_code as tc_hsn, tc.rate_bp as tc_rate,
           tc.price_threshold_minor as tc_thr, tc.rate_above_threshold_bp as tc_rate_above,
           coalesce(inv.on_hand, 0) - coalesce(inv.reserved, 0) as available
      into rec
    from public.product_variants v
    join public.products p on p.id = v.product_id
    join public.product_colors c on c.id = v.color_id
    left join public.tax_classes tc on tc.id = p.tax_class_id
    left join public.inventory inv on inv.variant_id = v.id
    where v.id = r.vid;
    v_found := found;

    v_issues := '{}';
    v_name := ''; v_color := ''; v_size := '';
    v_unit := 0; v_cmp := null; v_billable := false; v_onsale := false; v_avail := 0;
    v_tcode := null; v_hsn := null; v_rate := 0;

    v_public := v_found
                and rec.v_active and rec.v_deleted is null and rec.c_active
                and rec.p_status = 'published' and rec.p_deleted is null
                and (rec.p_publish is null or rec.p_publish <= now());

    if not v_public then
      v_issues := array['unavailable'];
    else
      v_billable := true;
      v_name  := rec.p_name;
      v_color := rec.c_name;
      v_size  := rec.v_size;

      v_sale_on := rec.p_sale is not null and rec.p_sale_start <= now() and now() < rec.p_sale_end;
      if rec.v_override is not null then
        v_unit := rec.v_override;                       -- override IS the price; no sale on top
      elsif v_sale_on then
        v_unit := rec.p_sale; v_cmp := rec.p_base; v_onsale := true;
      else
        v_unit := rec.p_base;
      end if;

      v_avail := greatest(rec.available, 0);
      if v_avail <= 0 then
        v_issues := array['out_of_stock'];
      elsif r.qty > v_avail then
        v_issues := array['insufficient_stock'];
      end if;

      if rec.p_tax_class_id is null then
        v_setup := array_append(v_setup, 'tax_class_missing');
      else
        v_tcode := rec.tc_code;
        v_hsn   := rec.tc_hsn;
        if rec.tc_thr is not null and v_unit > rec.tc_thr then
          v_rate := rec.tc_rate_above;
        else
          v_rate := rec.tc_rate;
        end if;
      end if;
    end if;

    n := n + 1;
    a_vid    := array_append(a_vid, r.vid);
    a_name   := array_append(a_name, v_name);
    a_color  := array_append(a_color, v_color);
    a_size   := array_append(a_size, v_size);
    a_unit   := array_append(a_unit, v_unit);
    a_cmp    := array_append(a_cmp, v_cmp);
    a_qty    := array_append(a_qty, r.qty);
    a_sub    := array_append(a_sub, case when v_billable then v_unit * r.qty else 0::bigint end);
    a_disc   := array_append(a_disc, 0::bigint);
    a_tax    := array_append(a_tax, 0::bigint);
    a_issues := array_append(a_issues, to_jsonb(v_issues));
    a_avail  := array_append(a_avail, v_avail);
    a_bill   := array_append(a_bill, v_billable);
    a_onsale := array_append(a_onsale, v_onsale);
    a_elig   := array_append(a_elig, false);
    a_tcode  := array_append(a_tcode, v_tcode);
    a_hsn    := array_append(a_hsn, v_hsn);
    a_rate   := array_append(a_rate, v_rate);
    v_subtotal := v_subtotal + case when v_billable then v_unit * r.qty else 0 end;
  end loop;

  -- ---- coupon (one at a time) ----------------------------------------------
  if v_coupon_in is not null then
    v_cp_code := v_coupon_in;
    if not v_trusted and not private.check_rate_limit('coupon_quote', private.caller_key(), 20, 600) then
      v_cp_err := 'RATE_LIMITED';
    else
      select c.id, c.code, c.is_active, c.discount_type, c.discount_value, c.max_discount_minor, c.min_order_minor,
             c.excludes_discounted_items, c.first_order_only, c.starts_at, c.ends_at,
             c.usage_limit_total, c.usage_limit_per_user
        into cp
      from public.coupons c
      where lower(c.code) = lower(v_coupon_in) and c.deleted_at is null;
      v_cp_found := found;

      if not v_cp_found or not cp.is_active then
        v_cp_err := 'COUPON_INVALID';
      else
        v_cp_code := cp.code;
        if cp.starts_at is not null and cp.starts_at > now() then
          v_cp_err := 'COUPON_NOT_STARTED';
        elsif cp.ends_at is not null and cp.ends_at <= now() then
          v_cp_err := 'COUPON_EXPIRED';
        elsif cp.usage_limit_total is not null
              and (select count(*) from public.coupon_redemptions cr
                   where cr.coupon_id = cp.id and cr.status in ('pending', 'redeemed')) >= cp.usage_limit_total then
          v_cp_err := 'COUPON_LIMIT_REACHED';
        elsif cp.usage_limit_per_user is not null and v_customer is not null
              and (select count(*) from public.coupon_redemptions cr
                   where cr.coupon_id = cp.id and cr.user_id = v_customer
                     and cr.status in ('pending', 'redeemed')) >= cp.usage_limit_per_user then
          v_cp_err := 'COUPON_ALREADY_USED';
        elsif cp.first_order_only
              and (v_customer is null
                   or exists (select 1 from public.orders o
                              where o.user_id = v_customer and o.order_status not in ('cancelled', 'expired'))) then
          v_cp_err := 'COUPON_NOT_ELIGIBLE';
        end if;

        if v_cp_err is null then
          -- which lines can the coupon discount?
          for i in 1..n loop
            a_elig[i] := a_bill[i] and not (cp.excludes_discounted_items and a_onsale[i]);
            if a_elig[i] then
              v_elig_sub := v_elig_sub + a_sub[i];
            end if;
          end loop;

          if v_elig_sub <= 0 then
            v_cp_err := 'COUPON_NOT_ELIGIBLE';
          elsif v_elig_sub < cp.min_order_minor then
            v_cp_err := 'COUPON_MIN_ORDER';
          else
            if cp.discount_type = 'percent' then
              v_d := (v_elig_sub * cp.discount_value) / 10000;          -- rounds down (in the shop's favour)
            else
              v_d := least(cp.discount_value, v_elig_sub);
            end if;
            if cp.max_discount_minor is not null then
              v_d := least(v_d, cp.max_discount_minor);
            end if;
            v_d := least(v_d, v_elig_sub);
            if v_d <= 0 then
              v_cp_err := 'COUPON_NOT_ELIGIBLE';
              v_d := 0;
            end if;
          end if;
        end if;
      end if;
    end if;

    if v_cp_err is null then
      v_cp_ok := true;
      -- share the discount across eligible lines in proportion to their value (whole paise)
      v_alloc := 0;
      for i in 1..n loop
        if a_elig[i] then
          a_disc[i] := (v_d * a_sub[i]) / v_elig_sub;
          v_alloc := v_alloc + a_disc[i];
        end if;
      end loop;
      -- the leftover paise go to the largest eligible line(s), never beyond a line's own value
      v_rem := v_d - v_alloc;
      if v_rem > 0 then
        for idx in select g from generate_series(1, n) as g where a_elig[g] order by a_sub[g] desc, g loop
          exit when v_rem = 0;
          v_give := least(v_rem, a_sub[idx] - a_disc[idx]);
          a_disc[idx] := a_disc[idx] + v_give;
          v_rem := v_rem - v_give;
        end loop;
      end if;
      v_disc_total := v_d;
    else
      v_d := 0;
      for i in 1..n loop
        a_disc[i] := 0;
      end loop;
    end if;

    v_coupon := jsonb_build_object('code', v_cp_code, 'valid', v_cp_ok, 'discount_minor', v_d);
    if not v_cp_ok then
      v_coupon := v_coupon || jsonb_build_object('error_code', v_cp_err);
    end if;
  end if;

  v_goods_after := v_subtotal - v_disc_total;

  -- ---- tax, extracted from what is paid for each line (prices include tax) --
  for i in 1..n loop
    if a_bill[i] and a_rate[i] > 0 then
      a_tax[i] := ((a_sub[i] - a_disc[i]) * a_rate[i] + (10000 + a_rate[i]) / 2) / (10000 + a_rate[i]);
    end if;
    v_tax_total := v_tax_total + a_tax[i];
  end loop;

  -- ---- shipping ------------------------------------------------------------
  if v_pin is null then
    v_ship_reason := 'pincode_required';
  elsif v_pin !~ '^[1-9][0-9]{5}$' then
    v_ship_reason := 'invalid_pincode';
  else
    select sp2.state as state, sp2.cod_available as cod_available, sp2.zone_id as zone_id
      into sp
    from public.serviceable_pincodes sp2
    join public.shipping_zones z on z.id = sp2.zone_id
    where sp2.pincode = v_pin and sp2.is_active and z.is_active;
    if not found then
      v_ship_reason := 'not_serviceable';
    else
      v_dest_state  := sp.state;
      v_cod_allowed := sp.cod_available;
      v_zone_id     := sp.zone_id;
      select sr.charge_minor as charge_minor, sr.free_above_minor as free_above_minor,
             sr.estimated_min_days as min_days, sr.estimated_max_days as max_days
        into rt
      from public.shipping_rates sr
      where sr.zone_id = v_zone_id and sr.method = v_ship_m and sr.is_active;
      if not found then
        v_ship_reason := 'not_configured';
        v_setup := array_append(v_setup, 'shipping_not_configured');
      elsif v_pay_m = 'cod' and not v_cod_allowed then
        v_ship_reason := 'cod_not_available';
      else
        v_ship_ok  := true;
        v_ship_min := rt.min_days;
        v_ship_max := rt.max_days;
        if v_goods_after > 0 then
          if rt.free_above_minor is not null and v_goods_after >= rt.free_above_minor then
            v_ship_charge := 0;
          else
            v_ship_charge := rt.charge_minor;
          end if;
        end if;
      end if;
    end if;
  end if;

  -- ---- cash on delivery charge --------------------------------------------
  if v_pay_m = 'cod' and v_goods_after > 0 then
    select case when jsonb_typeof(s.value) = 'number' then (s.value #>> '{}')::numeric::bigint end
      into v_cod_setting
    from public.settings_public s where s.key = 'cod_charge_minor';
    if v_cod_setting is null then
      v_setup := array_append(v_setup, 'cod_charge_not_set');
    else
      v_cod := greatest(v_cod_setting, 0);
    end if;
  end if;

  -- ---- tax breakup: CGST+SGST (same state) or IGST (other state) ------------
  select s.value #>> '{}' into v_seller_state
  from public.settings_public s where s.key = 'seller_state' and jsonb_typeof(s.value) = 'string';
  if v_dest_state is not null and v_seller_state is null then
    v_setup := array_append(v_setup, 'seller_state_not_set');
  end if;
  v_split := case
               when v_dest_state is null or v_seller_state is null then 'unknown'
               when lower(btrim(v_seller_state)) = lower(btrim(v_dest_state)) then 'intra'
               else 'inter'
             end;

  select coalesce(jsonb_agg(jsonb_build_object(
           'tax_class', g.code, 'hsn_code', g.hsn, 'rate_bp', g.rate,
           'taxable_value_minor', g.paid - g.tax, 'tax_minor', g.tax,
           'cgst_minor', case when v_split = 'intra' then g.tax / 2 end,
           'sgst_minor', case when v_split = 'intra' then g.tax - g.tax / 2 end,
           'igst_minor', case when v_split = 'inter' then g.tax end
         ) order by g.code, g.rate), '[]'::jsonb)
    into v_breakup
  from (
    select t.code, t.hsn, t.rate, sum(t.sub - t.disc)::bigint as paid, sum(t.tax)::bigint as tax
    from unnest(a_tcode, a_hsn, a_rate, a_sub, a_disc, a_tax, a_bill) as t(code, hsn, rate, sub, disc, tax, bill)
    where t.bill
    group by t.code, t.hsn, t.rate
  ) g;

  -- ---- totals and output ---------------------------------------------------
  v_total := v_subtotal - v_disc_total + v_ship_charge + v_cod;

  for i in 1..n loop
    v_lines := v_lines || jsonb_build_object(
      'variant_id',          a_vid[i],
      'product_name',        a_name[i],
      'color',               a_color[i],
      'size',                a_size[i],
      'unit_price_minor',    a_unit[i],
      'compare_at_minor',    a_cmp[i],
      'quantity',            a_qty[i],
      'line_subtotal_minor', a_sub[i],
      'line_discount_minor', a_disc[i],
      'tax_minor',           a_tax[i],
      'issues',              a_issues[i],
      'available_quantity',  a_avail[i]
    );
  end loop;

  return jsonb_build_object(
    'lines', v_lines,
    'coupon', v_coupon,
    'shipping', jsonb_build_object(
      'method', v_ship_m,
      'charge_minor', v_ship_charge,
      'estimated_min_days', v_ship_min,
      'estimated_max_days', v_ship_max,
      'serviceable', v_ship_ok,
      'reason', v_ship_reason,
      'cod_available', v_cod_allowed
    ),
    'cod_charge_minor', v_cod,
    'tax', jsonb_build_object('total_minor', v_tax_total, 'breakup', v_breakup),
    'subtotal_minor', v_subtotal,
    'discount_total_minor', v_disc_total,
    'total_minor', v_total,
    'currency', 'INR',
    'place_of_supply', v_dest_state,
    'setup_issues', to_jsonb(v_setup)
  );
end;
$$;

comment on function public.quote_cart(jsonb, text, text, text, text, uuid) is
  'The only price/total calculation. Input: [{variant_id, quantity}]. Never accepts prices. Call with POST (it records coupon-check hits).';

-- Visitors and signed-in users may preview a quote; nobody else needs it. (Defaults grant EXECUTE widely: set it explicitly.)
revoke all on function public.quote_cart(jsonb, text, text, text, text, uuid) from public;
grant execute on function public.quote_cart(jsonb, text, text, text, text, uuid) to anon, authenticated, service_role;

-- END OF FILE
