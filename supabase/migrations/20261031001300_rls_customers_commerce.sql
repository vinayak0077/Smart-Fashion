-- Smart Fashion | Phase 1 | 013 RLS policies: customers, commerce, orders, returns, inventory
-- A customer can only ever reach rows whose owner column equals their own auth.uid(); changing an ID in a
-- request returns nothing (PART 3.7). Nothing here lets the browser create or change orders, payments, refunds,
-- returns, stock or coupons: those writes happen only inside server functions (step 3) using the service role.
-- Re-runnable: every policy is dropped (if present) before it is created.

-- === CUSTOMER DATA ===
drop policy if exists "profiles_own_read" on public.profiles;
create policy "profiles_own_read" on public.profiles for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "profiles_staff_read" on public.profiles;
create policy "profiles_staff_read" on public.profiles for select to authenticated
  using (public.has_permission('customers.view'));

drop policy if exists "profiles_own_insert" on public.profiles;
create policy "profiles_own_insert" on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));

drop policy if exists "profiles_own_update" on public.profiles;
create policy "profiles_own_update" on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "addresses_own_all" on public.addresses;
create policy "addresses_own_all" on public.addresses for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "addresses_staff_read" on public.addresses;
create policy "addresses_staff_read" on public.addresses for select to authenticated
  using (public.has_permission('customers.view'));

drop policy if exists "wishlists_own_all" on public.wishlists;
create policy "wishlists_own_all" on public.wishlists for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "wishlist_items_own_all" on public.wishlist_items;
create policy "wishlist_items_own_all" on public.wishlist_items for all to authenticated
  using (exists (select 1 from public.wishlists w where w.id = wishlist_items.wishlist_id and w.user_id = (select auth.uid())))
  with check (exists (select 1 from public.wishlists w where w.id = wishlist_items.wishlist_id and w.user_id = (select auth.uid())) and exists (select 1 from public.products p where p.id = wishlist_items.product_id));

drop policy if exists "carts_own_all" on public.carts;
create policy "carts_own_all" on public.carts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "cart_items_own_all" on public.cart_items;
create policy "cart_items_own_all" on public.cart_items for all to authenticated
  using (exists (select 1 from public.carts c where c.id = cart_items.cart_id and c.user_id = (select auth.uid())))
  with check (exists (select 1 from public.carts c where c.id = cart_items.cart_id and c.user_id = (select auth.uid())) and exists (select 1 from public.product_variants v where v.id = cart_items.variant_id));

drop policy if exists "deletion_requests_own_read" on public.account_deletion_requests;
create policy "deletion_requests_own_read" on public.account_deletion_requests for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "deletion_requests_own_insert" on public.account_deletion_requests;
create policy "deletion_requests_own_insert" on public.account_deletion_requests for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'requested');

drop policy if exists "deletion_requests_own_cancel" on public.account_deletion_requests;
create policy "deletion_requests_own_cancel" on public.account_deletion_requests for update to authenticated
  using (user_id = (select auth.uid()) and status = 'requested')
  with check (user_id = (select auth.uid()) and status = 'cancelled');

drop policy if exists "deletion_requests_staff_read" on public.account_deletion_requests;
create policy "deletion_requests_staff_read" on public.account_deletion_requests for select to authenticated
  using (public.has_permission('customers.view') or public.has_permission('customers.manage'));

drop policy if exists "deletion_requests_staff_update" on public.account_deletion_requests;
create policy "deletion_requests_staff_update" on public.account_deletion_requests for update to authenticated
  using (public.has_permission('customers.manage'))
  with check (public.has_permission('customers.manage'));

-- === COMMERCE CONFIGURATION (not public: coupon codes must not be listed) ===
drop policy if exists "coupons_staff_manage" on public.coupons;
create policy "coupons_staff_manage" on public.coupons for all to authenticated
  using (public.has_permission('coupons.manage'))
  with check (public.has_permission('coupons.manage'));

drop policy if exists "coupon_redemptions_own_read" on public.coupon_redemptions;
create policy "coupon_redemptions_own_read" on public.coupon_redemptions for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "coupon_redemptions_staff_read" on public.coupon_redemptions;
create policy "coupon_redemptions_staff_read" on public.coupon_redemptions for select to authenticated
  using (public.has_permission('coupons.manage') or public.has_permission('orders.view'));

drop policy if exists "shipping_zones_staff_read" on public.shipping_zones;
create policy "shipping_zones_staff_read" on public.shipping_zones for select to authenticated
  using (public.has_permission('shipping.manage') or public.has_permission('orders.view'));

drop policy if exists "shipping_zones_staff_manage" on public.shipping_zones;
create policy "shipping_zones_staff_manage" on public.shipping_zones for all to authenticated
  using (public.has_permission('shipping.manage'))
  with check (public.has_permission('shipping.manage'));

drop policy if exists "shipping_rates_staff_read" on public.shipping_rates;
create policy "shipping_rates_staff_read" on public.shipping_rates for select to authenticated
  using (public.has_permission('shipping.manage') or public.has_permission('orders.view'));

drop policy if exists "shipping_rates_staff_manage" on public.shipping_rates;
create policy "shipping_rates_staff_manage" on public.shipping_rates for all to authenticated
  using (public.has_permission('shipping.manage'))
  with check (public.has_permission('shipping.manage'));

drop policy if exists "serviceable_pincodes_staff_read" on public.serviceable_pincodes;
create policy "serviceable_pincodes_staff_read" on public.serviceable_pincodes for select to authenticated
  using (public.has_permission('shipping.manage') or public.has_permission('orders.view'));

drop policy if exists "serviceable_pincodes_staff_manage" on public.serviceable_pincodes;
create policy "serviceable_pincodes_staff_manage" on public.serviceable_pincodes for all to authenticated
  using (public.has_permission('shipping.manage'))
  with check (public.has_permission('shipping.manage'));

-- Storefront delivery estimates and PIN checks go through quote_cart / a function (step 3), not through these tables.

-- === ORDERS AND PAYMENTS (read-only for the browser) ===
drop policy if exists "orders_own_read" on public.orders;
create policy "orders_own_read" on public.orders for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "orders_staff_read" on public.orders;
create policy "orders_staff_read" on public.orders for select to authenticated
  using (public.has_permission('orders.view'));

drop policy if exists "order_items_read_via_order" on public.order_items;
create policy "order_items_read_via_order" on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_items.order_id));

drop policy if exists "order_events_customer_read" on public.order_events;
create policy "order_events_customer_read" on public.order_events for select to authenticated
  using (visibility = 'customer' and exists (select 1 from public.orders o where o.id = order_events.order_id));

drop policy if exists "order_events_staff_read" on public.order_events;
create policy "order_events_staff_read" on public.order_events for select to authenticated
  using (public.has_permission('orders.view'));

drop policy if exists "order_transitions_staff_read" on public.order_status_transitions;
create policy "order_transitions_staff_read" on public.order_status_transitions for select to authenticated
  using (public.is_staff());

drop policy if exists "payments_staff_read" on public.payments;
create policy "payments_staff_read" on public.payments for select to authenticated
  using (public.has_permission('payments.view'));

drop policy if exists "payment_events_staff_read" on public.payment_events;
create policy "payment_events_staff_read" on public.payment_events for select to authenticated
  using (public.has_permission('payments.view'));

drop policy if exists "refunds_staff_read" on public.refunds;
create policy "refunds_staff_read" on public.refunds for select to authenticated
  using (public.has_permission('payments.view'));

-- Customers have NO direct access to payments, payment_events or refunds; they see payment_status on their order.

-- === RETURNS (created and progressed by server functions only) ===
drop policy if exists "return_requests_own_read" on public.return_requests;
create policy "return_requests_own_read" on public.return_requests for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "return_requests_staff_read" on public.return_requests;
create policy "return_requests_staff_read" on public.return_requests for select to authenticated
  using (public.has_permission('returns.view') or public.has_permission('returns.manage'));

drop policy if exists "return_items_read_via_request" on public.return_items;
create policy "return_items_read_via_request" on public.return_items for select to authenticated
  using (exists (select 1 from public.return_requests r where r.id = return_items.return_request_id));

-- === INVENTORY (read-only: exact stock is hidden from the public; writes via functions) ===
drop policy if exists "inventory_staff_read" on public.inventory;
create policy "inventory_staff_read" on public.inventory for select to authenticated
  using (public.has_permission('inventory.view') or public.has_permission('inventory.manage') or public.has_permission('catalog.manage'));

drop policy if exists "inventory_movements_staff_read" on public.inventory_movements;
create policy "inventory_movements_staff_read" on public.inventory_movements for select to authenticated
  using (public.has_permission('inventory.view') or public.has_permission('inventory.manage'));

drop policy if exists "stock_reservations_staff_read" on public.stock_reservations;
create policy "stock_reservations_staff_read" on public.stock_reservations for select to authenticated
  using (public.has_permission('inventory.view') or public.has_permission('orders.view'));

-- Public "in stock" flags will come from a SECURITY DEFINER function/view (step 3) so exact counts never leak.

-- END OF FILE
