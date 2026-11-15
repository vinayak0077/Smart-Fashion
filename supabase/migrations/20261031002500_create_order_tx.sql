-- Smart Fashion | Phase 1 step 3 part B | 006 create_order_tx (PART 3.4 "Order creation", D09, D10)
-- Called ONLY by the create-order Edge Function (step 4), as service_role. One transaction:
--   1. one order per idempotency key (a repeat or double-click returns the SAME order, never a second one)
--   2. re-runs quote_cart (the browser sends no prices; a total the customer saw may be passed to catch price changes)
--   3. refuses when anything is wrong: setup issues, not serviceable, line problems, bad coupon, price changed
--   4. inserts the order + item snapshots (name, SKU, colour, size, image, prices, discount, tax, HSN) + address snapshot
--   5. reserves the stock (locks inventory rows, all-or-nothing; reserve_stock has the final say on availability)
--   6. records a PENDING coupon redemption
--   7. COD: writes a 'cod' payment row; the order is confirmed straight away (stock sold) unless the private setting
--      cod_needs_staff_confirmation is true, in which case it waits as awaiting_confirmation
--   Online payment: the order stays pending_payment. The Edge Function then creates the Razorpay order and the payments row.
-- Any error undoes EVERYTHING (no half-made order, no stuck stock).
-- Error codes at the start of the message: VALIDATION_FAILED, NOT_FOUND, OUT_OF_STOCK (with JSON detail), PRICE_CHANGED (detail
--   expected/actual), CONFIG_MISSING (the owner must finish setup), COUPON_* (the coupon error from quote_cart).
-- Not done here (step 4, Edge Function): emails, admin notification, Razorpay call, CAPTCHA, guest token creation (it passes the hash in).
--
-- p_customer         {"name","email","phone"}
-- p_shipping_address {"full_name","phone","line1","line2"?,"landmark"?,"city","state","pincode"}
-- p_billing_address  same shape or null
-- p_expected_total_minor  the total the customer was shown (optional); a different real total raises PRICE_CHANGED
-- Returns { order_id, order_number, order_status, payment_method, total_minor, expires_at, already_exists }.

create or replace function public.create_order_tx(
  p_idempotency_key       uuid,
  p_items                 jsonb,
  p_customer              jsonb,
  p_shipping_address      jsonb,
  p_billing_address       jsonb   default null,
  p_coupon_code           text    default null,
  p_shipping_method       text    default 'standard',
  p_payment_method        text    default 'online',
  p_user_id               uuid    default null,
  p_guest_access_token_hash text  default null,
  p_expected_total_minor  bigint  default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_existing   record;
  v_expires    timestamptz;
  v_quote      jsonb;
  v_line       jsonb;
  v_issue      text;
  v_coupon     jsonb;
  v_cp         record;
  v_cp_found   boolean := false;
  v_name       text;
  v_email      text;
  v_phone      text;
  v_ship       jsonb;
  v_bill       jsonb;
  v_pincode    text;
  v_order_id   uuid := gen_random_uuid();
  v_order_no   text;
  v_needs_conf boolean := false;
  v_status     text := 'pending_payment';
  v_hold       timestamptz := null;
  v_hours      integer;
  v_total      bigint;
  v_info       record;
  v_rate       integer;
  v_image      text;
  v_items_res  jsonb;
  v_final      text;
begin
  -- ---- 1. one order per key (two simultaneous requests with the same key take turns) ----
  if p_idempotency_key is null then
    raise exception 'VALIDATION_FAILED: idempotency key is required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));

  select o.id, o.order_number, o.order_status, o.payment_method, o.total_minor, o.user_id into v_existing
  from public.orders o where o.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.user_id is distinct from p_user_id then
      raise exception 'VALIDATION_FAILED: this idempotency key was already used' using errcode = '22023';
    end if;
    select min(r.expires_at) into v_expires
    from public.stock_reservations r where r.order_id = v_existing.id and r.status = 'active';
    return jsonb_build_object('order_id', v_existing.id, 'order_number', v_existing.order_number,
                              'order_status', v_existing.order_status, 'payment_method', v_existing.payment_method,
                              'total_minor', v_existing.total_minor, 'expires_at', v_expires, 'already_exists', true);
  end if;

  -- ---- validate input -------------------------------------------------------
  if p_payment_method not in ('online', 'cod') then
    raise exception 'VALIDATION_FAILED: unknown payment method' using errcode = '22023';
  end if;
  if p_customer is null or jsonb_typeof(p_customer) <> 'object'
     or p_shipping_address is null or jsonb_typeof(p_shipping_address) <> 'object' then
    raise exception 'VALIDATION_FAILED: customer and shipping address are required' using errcode = '22023';
  end if;
  if p_billing_address is not null and jsonb_typeof(p_billing_address) <> 'object' then
    raise exception 'VALIDATION_FAILED: billing address must be an object' using errcode = '22023';
  end if;

  v_name  := nullif(btrim(p_customer ->> 'name'), '');
  v_email := nullif(btrim(p_customer ->> 'email'), '');
  v_phone := nullif(btrim(p_customer ->> 'phone'), '');
  if v_name is null or length(v_name) > 120 then
    raise exception 'VALIDATION_FAILED: a name of 1 to 120 characters is required' using errcode = '22023';
  end if;
  if v_email is null or length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'VALIDATION_FAILED: a valid email is required' using errcode = '22023';
  end if;
  if v_phone is null or v_phone !~ '^\+?[0-9 ()-]{7,20}$' then
    raise exception 'VALIDATION_FAILED: a valid phone number is required' using errcode = '22023';
  end if;

  v_pincode := nullif(btrim(p_shipping_address ->> 'pincode'), '');
  if nullif(btrim(p_shipping_address ->> 'full_name'), '') is null
     or nullif(btrim(p_shipping_address ->> 'line1'), '') is null
     or nullif(btrim(p_shipping_address ->> 'city'), '') is null
     or nullif(btrim(p_shipping_address ->> 'state'), '') is null
     or coalesce(p_shipping_address ->> 'phone', '') !~ '^\+?[0-9 ()-]{7,20}$'
     or coalesce(v_pincode, '') !~ '^[1-9][0-9]{5}$' then
    raise exception 'VALIDATION_FAILED: the shipping address is incomplete' using errcode = '22023';
  end if;
  -- only known keys are stored; the country is always India (D06)
  v_ship := jsonb_strip_nulls(jsonb_build_object(
    'full_name', btrim(p_shipping_address ->> 'full_name'), 'phone', btrim(p_shipping_address ->> 'phone'),
    'line1', btrim(p_shipping_address ->> 'line1'), 'line2', nullif(btrim(p_shipping_address ->> 'line2'), ''),
    'landmark', nullif(btrim(p_shipping_address ->> 'landmark'), ''), 'city', btrim(p_shipping_address ->> 'city'),
    'state', btrim(p_shipping_address ->> 'state'), 'pincode', v_pincode, 'country', 'India'));
  if p_billing_address is not null then
    if nullif(btrim(p_billing_address ->> 'full_name'), '') is null
       or nullif(btrim(p_billing_address ->> 'line1'), '') is null
       or nullif(btrim(p_billing_address ->> 'city'), '') is null
       or nullif(btrim(p_billing_address ->> 'state'), '') is null
       or coalesce(p_billing_address ->> 'pincode', '') !~ '^[1-9][0-9]{5}$' then
      raise exception 'VALIDATION_FAILED: the billing address is incomplete' using errcode = '22023';
    end if;
    v_bill := jsonb_strip_nulls(jsonb_build_object(
      'full_name', btrim(p_billing_address ->> 'full_name'), 'phone', nullif(btrim(p_billing_address ->> 'phone'), ''),
      'line1', btrim(p_billing_address ->> 'line1'), 'line2', nullif(btrim(p_billing_address ->> 'line2'), ''),
      'landmark', nullif(btrim(p_billing_address ->> 'landmark'), ''), 'city', btrim(p_billing_address ->> 'city'),
      'state', btrim(p_billing_address ->> 'state'), 'pincode', btrim(p_billing_address ->> 'pincode'), 'country', 'India'));
  end if;
  if p_user_id is not null then
    perform 1 from public.profiles p where p.id = p_user_id;
    if not found then
      raise exception 'NOT_FOUND: customer not found' using errcode = 'P0002';
    end if;
  end if;

  -- ---- 2. the authoritative quote ------------------------------------------
  v_quote := public.quote_cart(p_items, p_coupon_code, v_pincode, p_shipping_method, p_payment_method, p_user_id);

  -- ---- 3. refuse anything wrong --------------------------------------------
  if jsonb_array_length(v_quote -> 'lines') < 1 then
    raise exception 'VALIDATION_FAILED: the cart is empty' using errcode = '22023';
  end if;
  if jsonb_array_length(v_quote -> 'setup_issues') > 0 then
    raise exception 'CONFIG_MISSING: store setup is incomplete (%)', (v_quote -> 'setup_issues')::text using errcode = '22023';
  end if;
  if not coalesce((v_quote #>> '{shipping,serviceable}')::boolean, false) then
    raise exception 'VALIDATION_FAILED: delivery is not possible (%)', coalesce(v_quote #>> '{shipping,reason}', 'unknown') using errcode = '22023';
  end if;
  for v_line in select e from jsonb_array_elements(v_quote -> 'lines') as e loop
    select i into v_issue from jsonb_array_elements_text(v_line -> 'issues') as i limit 1;
    if v_issue in ('out_of_stock', 'insufficient_stock') then
      raise exception 'OUT_OF_STOCK: not enough stock'
        using detail = jsonb_build_object('variant_id', v_line ->> 'variant_id',
                                          'available', (v_line ->> 'available_quantity')::integer,
                                          'requested', (v_line ->> 'quantity')::integer)::text;
    elsif v_issue is not null then
      raise exception 'VALIDATION_FAILED: an item in the cart is no longer available' using errcode = '22023';
    end if;
  end loop;

  v_coupon := v_quote -> 'coupon';
  if v_coupon is not null and jsonb_typeof(v_coupon) = 'object' and not (v_coupon ->> 'valid')::boolean then
    raise exception '%: this coupon cannot be used', coalesce(v_coupon ->> 'error_code', 'COUPON_INVALID') using errcode = '22023';
  end if;

  if v_coupon is not null and jsonb_typeof(v_coupon) = 'object' then
    select c.id, c.usage_limit_per_user into v_cp
    from public.coupons c where lower(c.code) = lower(v_coupon ->> 'code') and c.deleted_at is null;
    v_cp_found := found;
    -- Guests: quote_cart cannot know who they are, so the per-person limit is checked here by email.
    if v_cp_found and p_user_id is null and v_cp.usage_limit_per_user is not null then
      if (select count(*) from public.orders o
          where lower(o.contact_email) = lower(v_email) and lower(o.coupon_code) = lower(v_coupon ->> 'code')
            and o.order_status not in ('cancelled', 'expired')) >= v_cp.usage_limit_per_user then
        raise exception 'COUPON_ALREADY_USED: this coupon was already used with this email' using errcode = '22023';
      end if;
    end if;
  end if;

  v_total := (v_quote ->> 'total_minor')::bigint;
  if v_total <= 0 then
    raise exception 'VALIDATION_FAILED: the order total must be more than zero' using errcode = '22023';
  end if;
  if p_expected_total_minor is not null and p_expected_total_minor <> v_total then
    raise exception 'PRICE_CHANGED: the total changed'
      using detail = jsonb_build_object('expected', p_expected_total_minor, 'actual', v_total)::text;
  end if;

  -- ---- 4. order ------------------------------------------------------------
  if p_payment_method = 'cod' then
    select coalesce((s.value #>> '{}')::boolean, false) into v_needs_conf
    from public.settings_private s where s.key = 'cod_needs_staff_confirmation' and jsonb_typeof(s.value) = 'boolean';
    v_needs_conf := coalesce(v_needs_conf, false);
    if v_needs_conf then
      v_status := 'awaiting_confirmation';
      -- a COD order waiting for staff is held longer than an unpaid online order (setting cod_confirmation_hours, 72 if unset)
      select case when jsonb_typeof(s.value) = 'number' then (s.value #>> '{}')::numeric::integer end into v_hours
      from public.settings_private s where s.key = 'cod_confirmation_hours';
      if v_hours is null or v_hours < 1 or v_hours > 720 then v_hours := 72; end if;
      v_hold := now() + make_interval(hours => v_hours);
    end if;
  end if;

  insert into public.orders (
    id, user_id, customer_name, contact_email, contact_phone, idempotency_key, order_status, payment_status, payment_method,
    guest_access_token_hash, subtotal_minor, discount_total_minor, shipping_charge_minor, cod_charge_minor, tax_total_minor,
    total_minor, coupon_code, shipping_method, tax_breakup, shipping_address, billing_address, place_of_supply)
  values (
    v_order_id, p_user_id, v_name, v_email, v_phone, p_idempotency_key, v_status, 'unpaid', p_payment_method,
    p_guest_access_token_hash, (v_quote ->> 'subtotal_minor')::bigint, (v_quote ->> 'discount_total_minor')::bigint,
    (v_quote #>> '{shipping,charge_minor}')::bigint, (v_quote ->> 'cod_charge_minor')::bigint,
    (v_quote #>> '{tax,total_minor}')::bigint, v_total,
    case when v_coupon is not null and jsonb_typeof(v_coupon) = 'object' then v_coupon ->> 'code' end,
    v_quote #>> '{shipping,method}', coalesce(v_quote #> '{tax,breakup}', '[]'::jsonb), v_ship, v_bill, v_quote ->> 'place_of_supply')
  returning order_number into v_order_no;

  -- item snapshots
  for v_line in select e from jsonb_array_elements(v_quote -> 'lines') as e loop
    select v.product_id as product_id, v.sku as sku, v.color_id as color_id,
           tc.code as tc_code, tc.hsn_code as hsn, tc.rate_bp as rate, tc.price_threshold_minor as thr,
           tc.rate_above_threshold_bp as rate_above
      into v_info
    from public.product_variants v
    join public.products p on p.id = v.product_id
    left join public.tax_classes tc on tc.id = p.tax_class_id
    where v.id = (v_line ->> 'variant_id')::uuid;

    -- same slab rule as quote_cart (the unit price before the coupon picks the rate); only the stored snapshot
    v_rate := case when v_info.thr is not null and (v_line ->> 'unit_price_minor')::bigint > v_info.thr
                   then v_info.rate_above else v_info.rate end;

    select pi.path_480 into v_image
    from public.product_images pi
    where pi.product_id = v_info.product_id and (pi.color_id = v_info.color_id or pi.color_id is null)
    order by (pi.color_id is null), pi.sort_order, pi.created_at
    limit 1;

    insert into public.order_items (order_id, product_id, variant_id, product_name, sku, color, size, image_path,
                                    unit_price_minor, compare_at_minor, quantity, line_subtotal_minor, line_discount_minor,
                                    tax_minor, tax_class_code, hsn_code, tax_rate_bp)
    values (v_order_id, v_info.product_id, (v_line ->> 'variant_id')::uuid, v_line ->> 'product_name', v_info.sku,
            v_line ->> 'color', v_line ->> 'size', v_image,
            (v_line ->> 'unit_price_minor')::bigint, (v_line ->> 'compare_at_minor')::bigint, (v_line ->> 'quantity')::integer,
            (v_line ->> 'line_subtotal_minor')::bigint, (v_line ->> 'line_discount_minor')::bigint,
            (v_line ->> 'tax_minor')::bigint, v_info.tc_code, v_info.hsn, v_rate);
  end loop;

  -- ---- 5. stock (final say on availability; raises OUT_OF_STOCK and undoes everything) ----
  perform public.reserve_stock(v_order_id, null, v_hold);
  select min(r.expires_at) into v_expires from public.stock_reservations r where r.order_id = v_order_id and r.status = 'active';

  -- ---- 6. coupon (pending until the order is confirmed) ----
  if v_cp_found then
    insert into public.coupon_redemptions (coupon_id, order_id, user_id, status, discount_minor)
    values (v_cp.id, v_order_id, p_user_id, 'pending', (v_quote ->> 'discount_total_minor')::bigint);
  end if;

  -- ---- 7. history, COD ----
  insert into public.order_events (order_id, event_type, to_status, actor_id, actor_type, visibility)
  values (v_order_id, 'order_created', v_status, p_user_id, case when p_user_id is null then 'system' else 'customer' end, 'customer');

  if p_payment_method = 'cod' then
    insert into public.payments (order_id, provider, method, status, amount_minor)
    values (v_order_id, 'cod', 'cod', 'created', v_total);
    if not v_needs_conf then
      perform public.transition_order(v_order_id, 'confirmed', null, p_user_id, 'system');
    end if;
  end if;

  select o.order_status into v_final from public.orders o where o.id = v_order_id;
  return jsonb_build_object('order_id', v_order_id, 'order_number', v_order_no, 'order_status', v_final,
                            'payment_method', p_payment_method, 'total_minor', v_total, 'expires_at', v_expires,
                            'already_exists', false);
end;
$$;

revoke all on function public.create_order_tx(uuid, jsonb, jsonb, jsonb, jsonb, text, text, text, uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.create_order_tx(uuid, jsonb, jsonb, jsonb, jsonb, text, text, text, uuid, text, bigint) to service_role;

-- END OF FILE
