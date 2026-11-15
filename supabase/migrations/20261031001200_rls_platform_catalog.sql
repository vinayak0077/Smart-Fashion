-- Smart Fashion | Phase 1 | 012 RLS policies: platform and catalog
-- Public read ONLY on intentionally public rows (published products etc.). Staff access = has_permission().
-- Child tables of products/collections use "exists (select 1 from products ...)": that sub-query runs under the
-- caller's own RLS, so a visitor sees children only of products the visitor may see, and staff see more.
-- Re-runnable: every policy is dropped (if present) before it is created.

-- === PLATFORM ===
drop policy if exists "roles_staff_read" on public.roles;
create policy "roles_staff_read" on public.roles for select to authenticated
  using (public.is_staff());

drop policy if exists "permissions_staff_read" on public.permissions;
create policy "permissions_staff_read" on public.permissions for select to authenticated
  using (public.is_staff());

drop policy if exists "role_permissions_staff_read" on public.role_permissions;
create policy "role_permissions_staff_read" on public.role_permissions for select to authenticated
  using (public.is_staff());

drop policy if exists "staff_members_read_own_or_manager" on public.staff_members;
create policy "staff_members_read_own_or_manager" on public.staff_members for select to authenticated
  using (user_id = (select auth.uid()) or public.has_permission('staff.manage'));

-- No INSERT/UPDATE/DELETE policy on staff_members: staff are created/disabled only by the Owner script and the
-- admin-staff-actions Edge Function (service role). Public signup can never grant staff access.

drop policy if exists "settings_public_read" on public.settings_public;
create policy "settings_public_read" on public.settings_public for select to anon, authenticated
  using (true);

drop policy if exists "settings_public_manage" on public.settings_public;
create policy "settings_public_manage" on public.settings_public for all to authenticated
  using (public.has_permission('settings.manage'))
  with check (public.has_permission('settings.manage'));

-- settings_private, rate_limits: RLS on, NO policy => closed to the browser. Server code only.

drop policy if exists "audit_log_staff_read" on public.audit_log;
create policy "audit_log_staff_read" on public.audit_log for select to authenticated
  using (public.has_permission('audit.view'));

-- audit_log: no INSERT policy (rows come from SECURITY DEFINER triggers); UPDATE/DELETE are revoked in 016 and blocked by trigger.

-- === CATALOG ===
drop policy if exists "tax_classes_staff_view" on public.tax_classes;
create policy "tax_classes_staff_view" on public.tax_classes for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage') or public.has_permission('tax.manage'));

drop policy if exists "tax_classes_staff_manage" on public.tax_classes;
create policy "tax_classes_staff_manage" on public.tax_classes for all to authenticated
  using (public.has_permission('tax.manage'))
  with check (public.has_permission('tax.manage'));

drop policy if exists "size_guides_public_read" on public.size_guides;
create policy "size_guides_public_read" on public.size_guides for select to anon, authenticated
  using (true);

drop policy if exists "size_guides_staff_manage" on public.size_guides;
create policy "size_guides_staff_manage" on public.size_guides for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "categories_public_read" on public.categories;
create policy "categories_public_read" on public.categories for select to anon, authenticated
  using (is_active and deleted_at is null);

drop policy if exists "collections_public_read" on public.collections;
create policy "collections_public_read" on public.collections for select to anon, authenticated
  using (is_active and deleted_at is null and (publish_at is null or publish_at <= now()));

drop policy if exists "products_public_read" on public.products;
create policy "products_public_read" on public.products for select to anon, authenticated
  using (status = 'published' and deleted_at is null and (publish_at is null or publish_at <= now()));

drop policy if exists "product_categories_public_read" on public.product_categories;
create policy "product_categories_public_read" on public.product_categories for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_categories.product_id) and exists (select 1 from public.categories c where c.id = product_categories.category_id));

drop policy if exists "collection_products_public_read" on public.collection_products;
create policy "collection_products_public_read" on public.collection_products for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = collection_products.product_id) and exists (select 1 from public.collections c where c.id = collection_products.collection_id));

drop policy if exists "product_colors_public_read" on public.product_colors;
create policy "product_colors_public_read" on public.product_colors for select to anon, authenticated
  using (is_active and exists (select 1 from public.products p where p.id = product_colors.product_id));

drop policy if exists "product_images_public_read" on public.product_images;
create policy "product_images_public_read" on public.product_images for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_images.product_id));

drop policy if exists "product_variants_public_read" on public.product_variants;
create policy "product_variants_public_read" on public.product_variants for select to anon, authenticated
  using (is_active and deleted_at is null and exists (select 1 from public.products p where p.id = product_variants.product_id));

drop policy if exists "related_products_public_read" on public.related_products;
create policy "related_products_public_read" on public.related_products for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = related_products.product_id) and exists (select 1 from public.products p where p.id = related_products.related_product_id));

drop policy if exists "faqs_public_read" on public.faqs;
create policy "faqs_public_read" on public.faqs for select to anon, authenticated
  using (is_published and (scope = 'global' or (scope = 'category' and exists (select 1 from public.categories c where c.id = faqs.category_id)) or (scope = 'product' and exists (select 1 from public.products p where p.id = faqs.product_id))));

drop policy if exists "categories_staff_view" on public.categories;
create policy "categories_staff_view" on public.categories for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "categories_staff_manage" on public.categories;
create policy "categories_staff_manage" on public.categories for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "collections_staff_view" on public.collections;
create policy "collections_staff_view" on public.collections for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "collections_staff_manage" on public.collections;
create policy "collections_staff_manage" on public.collections for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "products_staff_view" on public.products;
create policy "products_staff_view" on public.products for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "products_staff_manage" on public.products;
create policy "products_staff_manage" on public.products for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "product_categories_staff_view" on public.product_categories;
create policy "product_categories_staff_view" on public.product_categories for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "product_categories_staff_manage" on public.product_categories;
create policy "product_categories_staff_manage" on public.product_categories for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "collection_products_staff_view" on public.collection_products;
create policy "collection_products_staff_view" on public.collection_products for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "collection_products_staff_manage" on public.collection_products;
create policy "collection_products_staff_manage" on public.collection_products for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "product_colors_staff_view" on public.product_colors;
create policy "product_colors_staff_view" on public.product_colors for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "product_colors_staff_manage" on public.product_colors;
create policy "product_colors_staff_manage" on public.product_colors for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "product_images_staff_view" on public.product_images;
create policy "product_images_staff_view" on public.product_images for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "product_images_staff_manage" on public.product_images;
create policy "product_images_staff_manage" on public.product_images for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "product_variants_staff_view" on public.product_variants;
create policy "product_variants_staff_view" on public.product_variants for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "product_variants_staff_manage" on public.product_variants;
create policy "product_variants_staff_manage" on public.product_variants for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "related_products_staff_view" on public.related_products;
create policy "related_products_staff_view" on public.related_products for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "related_products_staff_manage" on public.related_products;
create policy "related_products_staff_manage" on public.related_products for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

drop policy if exists "faqs_staff_view" on public.faqs;
create policy "faqs_staff_view" on public.faqs for select to authenticated
  using (public.has_permission('catalog.view') or public.has_permission('catalog.manage'));

drop policy if exists "faqs_staff_manage" on public.faqs;
create policy "faqs_staff_manage" on public.faqs for all to authenticated
  using (public.has_permission('catalog.manage'))
  with check (public.has_permission('catalog.manage'));

-- No customer write policy anywhere in the catalog. Inventory has its own (read-only) policies in 013.

-- END OF FILE
