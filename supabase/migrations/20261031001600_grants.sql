-- Smart Fashion | Phase 1 | 016 grants (least privilege) and append-only lock
-- Two layers protect every table: (1) GRANTs say which operations a role may even attempt, (2) RLS policies say
-- which ROWS. This file is layer 1. It first removes everything from the browser roles, then grants only what the
-- policies in 012-015 use. Tables not listed (settings_private, rate_limits, email_outbox) stay fully closed.
--
-- IMPORTANT for later migrations: new tables get NO browser access by default (see ALTER DEFAULT PRIVILEGES).
-- A new table must add its own GRANT and its own RLS policy.
-- IMPORTANT for repositories (Phase 2): the orders table hides one column from the browser
-- (guest_access_token_hash), so `select=*` on orders FAILS with "permission denied". Name the columns.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- Visitors (anon): read-only on intentionally public tables. RLS still limits rows to published/active ones.
grant select on public.categories, public.collections, public.products, public.product_categories, public.collection_products, public.product_colors, public.product_images, public.product_variants, public.related_products, public.faqs, public.size_guides, public.reviews, public.articles, public.homepage_sections, public.banners, public.announcement_bars, public.navigation_menus, public.navigation_items, public.content_pages, public.settings_public to anon;

-- Signed-in users (customers AND staff share this role; RLS decides who may do what).
-- Read-only tables:
grant select on public.roles, public.permissions, public.role_permissions, public.staff_members, public.audit_log, public.order_status_transitions, public.order_items, public.order_events, public.payments, public.payment_events, public.refunds, public.return_requests, public.return_items, public.inventory, public.inventory_movements, public.stock_reservations, public.coupon_redemptions to authenticated;

-- Tables the browser may write (RLS restricts to the owner's rows, or to staff with the right permission):
grant select on public.reviews to authenticated;
grant select, insert, update, delete on public.tax_classes, public.size_guides, public.categories, public.collections, public.products, public.product_categories, public.collection_products, public.product_colors, public.product_images, public.product_variants, public.related_products, public.faqs, public.settings_public, public.coupons, public.shipping_zones, public.shipping_rates, public.serviceable_pincodes, public.addresses, public.wishlists, public.wishlist_items, public.carts, public.cart_items, public.articles, public.homepage_sections, public.banners, public.announcement_bars, public.navigation_menus, public.navigation_items, public.content_pages to authenticated;

-- Column-limited access
-- profiles: a person can edit only these four fields (never anonymized_at, is_demo, created_at).
grant select on public.profiles to authenticated;
grant insert (id, full_name, phone, avatar_path, marketing_opt_in) on public.profiles to authenticated;
grant update (full_name, phone, avatar_path, marketing_opt_in) on public.profiles to authenticated;

-- account deletion: customer inserts/cancels; staff (customers.manage) progress it.
grant select on public.account_deletion_requests to authenticated;
grant insert (user_id, status, reason) on public.account_deletion_requests to authenticated;
grant update (status, staff_note, scheduled_for, processed_at, processed_by) on public.account_deletion_requests to authenticated;

-- support: staff update ticket state; staff add messages.
grant select on public.support_requests to authenticated;
grant update (status, priority, assigned_to) on public.support_requests to authenticated;
grant select on public.support_messages to authenticated;
grant insert (request_id, author_type, author_id, body, is_internal, attachment_paths) on public.support_messages to authenticated;

-- reviews: staff may change only moderation fields.
grant select on public.reviews to authenticated;
grant update (status, moderated_by, moderated_at, moderation_note) on public.reviews to authenticated;

-- notifications: staff may only mark read/resolved.
grant select on public.notifications to authenticated;
grant update (is_read, read_by, read_at, resolved_at) on public.notifications to authenticated;

-- orders: readable, but NEVER the guest access token hash column.
do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'orders'
    and column_name <> 'guest_access_token_hash';
  execute format('grant select (%s) on public.orders to authenticated', v_cols);
end;
$$;

-- Append-only tables: nobody can UPDATE, DELETE or TRUNCATE (service_role included). Triggers from 001 also block
-- UPDATE/DELETE. Inserts come only from SECURITY DEFINER functions/triggers and server code.
revoke update, delete, truncate on public.audit_log          from anon, authenticated, service_role;
revoke update, delete, truncate on public.order_events       from anon, authenticated, service_role;
revoke update, delete, truncate on public.inventory_movements from anon, authenticated, service_role;

-- END OF FILE
