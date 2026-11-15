-- Smart Fashion | Phase 1 step 3 part B | 003 audit triggers (PART 3.5 audit_log, append-only)
-- One generic trigger function writes a row to audit_log for every INSERT / UPDATE / DELETE on the sensitive tables below.
-- The summary holds ONLY a short list of safe fields (never emails, phones, addresses, tokens, hashes or provider payloads).
-- For an UPDATE it stores just the fields that changed ("before" and "after"). If nothing safe changed, no row is written
-- (so routine updated_at / version bumps do not fill the log).
-- Actor = the signed-in user (auth.uid()), with the staff role looked up when they are staff; null for server/system work.
-- Reading the log needs the 'audit.view' permission (already covered by the RLS policies); nobody can edit or delete it.
-- Tables audited: orders, payments, refunds, return_requests, coupons, products, product_variants, tax_classes,
--                 settings_public, settings_private, staff_members, role_permissions, shipping_zones, shipping_rates,
--                 inventory, account_deletion_requests, reviews.

create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_safe    text[] := tg_argv::text[];          -- field names allowed in the summary (given when the trigger is attached)
  v_old     jsonb;
  v_new     jsonb;
  v_before  jsonb := '{}'::jsonb;
  v_after   jsonb := '{}'::jsonb;
  v_key     text;
  v_row     jsonb;
  v_actor   uuid;
  v_role    text;
  v_entity  text;
  v_demo    boolean := false;
begin
  -- server functions (Edge Functions run as service_role, so auth.uid() is empty) may name the real actor for this
  -- transaction with set_config('app.actor_id', '<uuid>', true); transition_order does this.
  v_actor := coalesce(auth.uid(), nullif(current_setting('app.actor_id', true), '')::uuid);
  if v_actor is not null then
    select r.key into v_role
    from public.staff_members s join public.roles r on r.id = s.role_id
    where s.user_id = v_actor;
  end if;

  if tg_op = 'DELETE' then
    v_row := to_jsonb(old);
  else
    v_row := to_jsonb(new);
  end if;
  v_entity := coalesce(v_row ->> 'id', v_row ->> 'key', v_row ->> 'user_id', v_row ->> 'variant_id');
  if tg_table_name = 'role_permissions' then
    v_entity := (v_row ->> 'role_id') || ':' || (v_row ->> 'permission_key');
  end if;
  v_demo := coalesce((v_row ->> 'is_demo')::boolean, false);

  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
    foreach v_key in array v_safe loop
      if v_new ? v_key then v_after := v_after || jsonb_build_object(v_key, v_new -> v_key); end if;
    end loop;
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
    foreach v_key in array v_safe loop
      if v_old ? v_key then v_before := v_before || jsonb_build_object(v_key, v_old -> v_key); end if;
    end loop;
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    foreach v_key in array v_safe loop
      if (v_old -> v_key) is distinct from (v_new -> v_key) then
        v_before := v_before || jsonb_build_object(v_key, v_old -> v_key);
        v_after  := v_after  || jsonb_build_object(v_key, v_new -> v_key);
      end if;
    end loop;
    if v_after = '{}'::jsonb then
      return new;                                   -- nothing safe changed: no audit row
    end if;
  end if;

  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, summary, is_demo)
  values (v_actor, v_role, lower(tg_op), tg_table_name, v_entity,
          jsonb_build_object('before', v_before, 'after', v_after), v_demo);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function private.audit_row_change() from public, anon, authenticated;

-- Attach helper: attach_audit('public.orders', array['order_status', ...])
create or replace function private.attach_audit(p_table regclass, p_fields text[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_args text;
begin
  select string_agg(quote_literal(f), ', ') into v_args from unnest(p_fields) as f;
  execute format('drop trigger if exists trg_audit on %s', p_table);
  execute format('create trigger trg_audit after insert or update or delete on %s for each row execute function private.audit_row_change(%s)',
                 p_table, v_args);
end;
$$;
revoke all on function private.attach_audit(regclass, text[]) from public, anon, authenticated;

select private.attach_audit('public.orders', array['order_number','order_status','payment_status','payment_method','requires_attention',
  'attention_reason','subtotal_minor','discount_total_minor','shipping_charge_minor','cod_charge_minor','total_minor','coupon_code',
  'invoice_number','courier_name','tracking_number','cancellation_reason']);
select private.attach_audit('public.payments', array['order_id','provider','method','status','amount_minor','provider_order_id',
  'provider_payment_id','signature_verified_at','paid_at','reconciled_by','reconciled_at','failure_code']);
select private.attach_audit('public.refunds', array['order_id','payment_id','return_request_id','amount_minor','status','provider_refund_id',
  'initiated_by','processed_at']);
select private.attach_audit('public.return_requests', array['order_id','request_type','status','reason_code','reviewed_by','reviewed_at','closed_at']);
select private.attach_audit('public.coupons', array['code','is_active','discount_type','discount_value','max_discount_minor','min_order_minor',
  'starts_at','ends_at','usage_limit_total','usage_limit_per_user','deleted_at']);
select private.attach_audit('public.products', array['slug','name','status','publish_at','base_price_minor','sale_price_minor','sale_start',
  'sale_end','tax_class_id','deleted_at']);
select private.attach_audit('public.product_variants', array['product_id','sku','size','price_override_minor','is_active','deleted_at']);
select private.attach_audit('public.tax_classes', array['code','hsn_code','rate_bp','price_threshold_minor','rate_above_threshold_bp','is_active']);
select private.attach_audit('public.settings_public', array['key','value']);
select private.attach_audit('public.settings_private', array['key','version']);   -- value NOT logged (may be sensitive); the version number shows that it changed
select private.attach_audit('public.staff_members', array['user_id','role_id','is_active','disabled_at']);
select private.attach_audit('public.role_permissions', array['role_id','permission_key']);
select private.attach_audit('public.inventory', array['variant_id','low_stock_threshold']);   -- stock quantities are explained by inventory_movements, so they are not repeated here
select private.attach_audit('public.account_deletion_requests', array['user_id','status','processed_by','processed_at','scheduled_for']);
select private.attach_audit('public.reviews', array['product_id','rating','status','moderated_by','moderated_at']);

-- Shipping tables exist from migration 000500 (not re-read here): audit them only if they exist.
do $$
begin
  if to_regclass('public.shipping_zones') is not null then
    perform private.attach_audit('public.shipping_zones', array['name','is_active']);
  end if;
  if to_regclass('public.shipping_rates') is not null then
    perform private.attach_audit('public.shipping_rates', array['zone_id','method','charge_minor','free_above_minor','is_active']);
  end if;
end $$;

-- END OF FILE
