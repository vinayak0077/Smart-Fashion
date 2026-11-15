-- Smart Fashion | Phase 1 | 011 RLS helpers and "RLS on everywhere"
-- has_permission() is the ONLY way policies (and Edge Functions) ask "may this person do X?".
-- Role data comes from staff_members / role_permissions, never from the client or from a profile field.
--
-- Staff must have a verified second factor (D12: TOTP mandatory for staff). Supabase puts the session's
-- assurance level in the JWT claim "aal"; permissions are granted only when it is "aal2".
-- Consequence: a staff member who has not enrolled/verified TOTP can sign in but gets NO admin data.
--
-- SECURITY DEFINER lets the function read staff_members without being blocked by that table's own RLS.
-- search_path is empty and every name is schema-qualified (prevents search-path hijacking).
-- EXECUTE stays available to anon/authenticated on purpose: RLS policies call it while evaluating a request.

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
     and exists (
       select 1
       from public.staff_members s
       join public.role_permissions rp on rp.role_id = s.role_id
       where s.user_id = (select auth.uid())
         and s.is_active
         and rp.permission_key = p_permission
     );
$$;

-- True for any active staff member with a verified second factor.
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
     and exists (
       select 1 from public.staff_members s
       where s.user_id = (select auth.uid()) and s.is_active
     );
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security ON for every table (all 56). With RLS on and no policy, a table is closed to
-- anon and authenticated. Policies are added in the next migrations. The check script
-- scripts/check-rls-coverage.mjs fails if a table is created but missing from this list.
-- Tables that intentionally have NO policy (server code only): settings_private, rate_limits, email_outbox.
-- ---------------------------------------------------------------------------
alter table public.account_deletion_requests enable row level security;
alter table public.addresses enable row level security;
alter table public.announcement_bars enable row level security;
alter table public.articles enable row level security;
alter table public.audit_log enable row level security;
alter table public.banners enable row level security;
alter table public.cart_items enable row level security;
alter table public.carts enable row level security;
alter table public.categories enable row level security;
alter table public.collection_products enable row level security;
alter table public.collections enable row level security;
alter table public.content_pages enable row level security;
alter table public.coupon_redemptions enable row level security;
alter table public.coupons enable row level security;
alter table public.email_outbox enable row level security;
alter table public.faqs enable row level security;
alter table public.homepage_sections enable row level security;
alter table public.inventory enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.navigation_items enable row level security;
alter table public.navigation_menus enable row level security;
alter table public.notifications enable row level security;
alter table public.order_events enable row level security;
alter table public.order_items enable row level security;
alter table public.order_status_transitions enable row level security;
alter table public.orders enable row level security;
alter table public.payment_events enable row level security;
alter table public.payments enable row level security;
alter table public.permissions enable row level security;
alter table public.product_categories enable row level security;
alter table public.product_colors enable row level security;
alter table public.product_images enable row level security;
alter table public.product_variants enable row level security;
alter table public.products enable row level security;
alter table public.profiles enable row level security;
alter table public.rate_limits enable row level security;
alter table public.refunds enable row level security;
alter table public.related_products enable row level security;
alter table public.return_items enable row level security;
alter table public.return_requests enable row level security;
alter table public.reviews enable row level security;
alter table public.role_permissions enable row level security;
alter table public.roles enable row level security;
alter table public.serviceable_pincodes enable row level security;
alter table public.settings_private enable row level security;
alter table public.settings_public enable row level security;
alter table public.shipping_rates enable row level security;
alter table public.shipping_zones enable row level security;
alter table public.size_guides enable row level security;
alter table public.staff_members enable row level security;
alter table public.stock_reservations enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_requests enable row level security;
alter table public.tax_classes enable row level security;
alter table public.wishlist_items enable row level security;
alter table public.wishlists enable row level security;

-- END OF FILE
