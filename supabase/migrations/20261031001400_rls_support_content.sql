-- Smart Fashion | Phase 1 | 014 RLS policies: support, reviews, notifications, content
-- Customers never write support/review rows directly: those go through rate-limited, CAPTCHA-checked server
-- paths (step 3/4). Internal staff notes (is_internal) are never readable by customers.
-- Re-runnable: every policy is dropped (if present) before it is created.

-- === SUPPORT ===
drop policy if exists "support_requests_own_read" on public.support_requests;
create policy "support_requests_own_read" on public.support_requests for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "support_requests_staff_read" on public.support_requests;
create policy "support_requests_staff_read" on public.support_requests for select to authenticated
  using (public.has_permission('support.view') or public.has_permission('support.manage'));

drop policy if exists "support_requests_staff_update" on public.support_requests;
create policy "support_requests_staff_update" on public.support_requests for update to authenticated
  using (public.has_permission('support.manage'))
  with check (public.has_permission('support.manage'));

drop policy if exists "support_messages_customer_read" on public.support_messages;
create policy "support_messages_customer_read" on public.support_messages for select to authenticated
  using (is_internal = false and exists (select 1 from public.support_requests r where r.id = support_messages.request_id and r.user_id = (select auth.uid())));

drop policy if exists "support_messages_staff_read" on public.support_messages;
create policy "support_messages_staff_read" on public.support_messages for select to authenticated
  using (public.has_permission('support.view') or public.has_permission('support.manage'));

drop policy if exists "support_messages_staff_insert" on public.support_messages;
create policy "support_messages_staff_insert" on public.support_messages for insert to authenticated
  with check (public.has_permission('support.manage') and author_type = 'staff' and author_id = (select auth.uid()));

-- support_messages: no UPDATE/DELETE policy (messages are immutable once sent).

-- === REVIEWS ===
drop policy if exists "reviews_public_read" on public.reviews;
create policy "reviews_public_read" on public.reviews for select to anon, authenticated
  using (status = 'approved' and exists (select 1 from public.products p where p.id = reviews.product_id));

drop policy if exists "reviews_own_read" on public.reviews;
create policy "reviews_own_read" on public.reviews for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "reviews_staff_read" on public.reviews;
create policy "reviews_staff_read" on public.reviews for select to authenticated
  using (public.has_permission('reviews.moderate'));

drop policy if exists "reviews_staff_moderate" on public.reviews;
create policy "reviews_staff_moderate" on public.reviews for update to authenticated
  using (public.has_permission('reviews.moderate'))
  with check (public.has_permission('reviews.moderate'));

-- reviews: customers submit/edit through the review function (eligibility check, step 3); no direct write policy.

-- === NOTIFICATIONS (email_outbox has no policy: server only) ===
drop policy if exists "notifications_staff_read" on public.notifications;
create policy "notifications_staff_read" on public.notifications for select to authenticated
  using (public.has_permission('notifications.view') and public.has_permission(required_permission));

drop policy if exists "notifications_staff_update" on public.notifications;
create policy "notifications_staff_update" on public.notifications for update to authenticated
  using (public.has_permission('notifications.view') and public.has_permission(required_permission))
  with check (public.has_permission('notifications.view') and public.has_permission(required_permission));

-- === CONTENT (published rows are public; scheduling evaluated at read time, D22) ===
drop policy if exists "articles_public_read" on public.articles;
create policy "articles_public_read" on public.articles for select to anon, authenticated
  using (status = 'published' and deleted_at is null and (publish_at is null or publish_at <= now()));

drop policy if exists "homepage_sections_public_read" on public.homepage_sections;
create policy "homepage_sections_public_read" on public.homepage_sections for select to anon, authenticated
  using (status = 'published' and (publish_at is null or publish_at <= now()));

drop policy if exists "banners_public_read" on public.banners;
create policy "banners_public_read" on public.banners for select to anon, authenticated
  using (status = 'published' and (publish_at is null or publish_at <= now()) and (unpublish_at is null or unpublish_at > now()));

drop policy if exists "announcement_bars_public_read" on public.announcement_bars;
create policy "announcement_bars_public_read" on public.announcement_bars for select to anon, authenticated
  using (is_active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));

drop policy if exists "navigation_menus_public_read" on public.navigation_menus;
create policy "navigation_menus_public_read" on public.navigation_menus for select to anon, authenticated
  using (true);

drop policy if exists "navigation_items_public_read" on public.navigation_items;
create policy "navigation_items_public_read" on public.navigation_items for select to anon, authenticated
  using (is_active);

drop policy if exists "content_pages_public_read" on public.content_pages;
create policy "content_pages_public_read" on public.content_pages for select to anon, authenticated
  using (status = 'published' and deleted_at is null and (publish_at is null or publish_at <= now()));

drop policy if exists "articles_staff_manage" on public.articles;
create policy "articles_staff_manage" on public.articles for all to authenticated
  using (public.has_permission('content.manage'))
  with check (public.has_permission('content.manage'));

drop policy if exists "homepage_sections_staff_manage" on public.homepage_sections;
create policy "homepage_sections_staff_manage" on public.homepage_sections for all to authenticated
  using (public.has_permission('content.manage'))
  with check (public.has_permission('content.manage'));

drop policy if exists "banners_staff_manage" on public.banners;
create policy "banners_staff_manage" on public.banners for all to authenticated
  using (public.has_permission('content.manage'))
  with check (public.has_permission('content.manage'));

drop policy if exists "announcement_bars_staff_manage" on public.announcement_bars;
create policy "announcement_bars_staff_manage" on public.announcement_bars for all to authenticated
  using (public.has_permission('content.manage'))
  with check (public.has_permission('content.manage'));

drop policy if exists "navigation_menus_staff_manage" on public.navigation_menus;
create policy "navigation_menus_staff_manage" on public.navigation_menus for all to authenticated
  using (public.has_permission('content.manage'))
  with check (public.has_permission('content.manage'));

drop policy if exists "navigation_items_staff_manage" on public.navigation_items;
create policy "navigation_items_staff_manage" on public.navigation_items for all to authenticated
  using (public.has_permission('content.manage'))
  with check (public.has_permission('content.manage'));

drop policy if exists "content_pages_staff_manage" on public.content_pages;
create policy "content_pages_staff_manage" on public.content_pages for all to authenticated
  using (public.has_permission('content.manage'))
  with check (public.has_permission('content.manage'));

-- END OF FILE
