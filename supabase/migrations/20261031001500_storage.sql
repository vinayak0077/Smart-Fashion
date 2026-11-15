-- Smart Fashion | Phase 1 | 015 storage buckets and policies (PART 3.6)
-- Type and size limits are set ON THE BUCKET, so they hold even if browser checks are bypassed.
-- SVG is not allowed in any bucket (SVG can carry scripts). The browser resizes to WebP before upload (D19).
-- Private files are served only by short-lived signed URLs (created by the storage adapter, Phase 2).
-- Public buckets need no SELECT policy for visitors: files are fetched by public URL. The SELECT policies below
-- exist so staff (and owners of private files) can list and sign them.
-- Upload path convention for private buckets:  <user_id>/<request_id>/<filename>
--   return-evidence -> request_id is a return_requests.id;  support-files -> a support_requests.id

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('product-images',  'product-images',  true,  2097152, array['image/webp','image/jpeg','image/png']),
  ('content-images',  'content-images',  true,  3145728, array['image/webp','image/jpeg','image/png']),
  ('avatars',         'avatars',         false, 1048576, array['image/webp','image/jpeg','image/png']),
  ('return-evidence', 'return-evidence', false, 5242880, array['image/webp','image/jpeg','image/png']),
  ('support-files',   'support-files',   false, 5242880, array['image/webp','image/jpeg','image/png','application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- product-images: staff with catalog permission write; Owner has every permission.
-- ---------------------------------------------------------------------------
drop policy if exists "product_images_staff_read" on storage.objects;
create policy "product_images_staff_read" on storage.objects for select to authenticated
  using (bucket_id = 'product-images' and (public.has_permission('catalog.view') or public.has_permission('catalog.manage')));

drop policy if exists "product_images_staff_insert" on storage.objects;
create policy "product_images_staff_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.has_permission('catalog.manage'));

drop policy if exists "product_images_staff_update" on storage.objects;
create policy "product_images_staff_update" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.has_permission('catalog.manage'))
  with check (bucket_id = 'product-images' and public.has_permission('catalog.manage'));

drop policy if exists "product_images_staff_delete" on storage.objects;
create policy "product_images_staff_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.has_permission('catalog.manage'));

-- ---------------------------------------------------------------------------
-- content-images: Content Manager / Owner.
-- ---------------------------------------------------------------------------
drop policy if exists "content_images_staff_read" on storage.objects;
create policy "content_images_staff_read" on storage.objects for select to authenticated
  using (bucket_id = 'content-images' and public.has_permission('content.manage'));

drop policy if exists "content_images_staff_insert" on storage.objects;
create policy "content_images_staff_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'content-images' and public.has_permission('content.manage'));

drop policy if exists "content_images_staff_update" on storage.objects;
create policy "content_images_staff_update" on storage.objects for update to authenticated
  using (bucket_id = 'content-images' and public.has_permission('content.manage'))
  with check (bucket_id = 'content-images' and public.has_permission('content.manage'));

drop policy if exists "content_images_staff_delete" on storage.objects;
create policy "content_images_staff_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'content-images' and public.has_permission('content.manage'));

-- ---------------------------------------------------------------------------
-- avatars (private): a person reads/writes ONLY inside their own folder  <user_id>/...
-- ---------------------------------------------------------------------------
drop policy if exists "avatars_own_read" on storage.objects;
create policy "avatars_own_read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars_own_insert" on storage.objects;
create policy "avatars_own_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars_own_update" on storage.objects;
create policy "avatars_own_update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars_own_delete" on storage.objects;
create policy "avatars_own_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- return-evidence (private): the customer may ADD files only to a return request that is theirs
-- (folder 1 = their id, folder 2 = a return_requests row they own) and read their own files.
-- Files cannot be changed or deleted by the customer (evidence stays as submitted).
-- Staff with returns permission may read.
-- ---------------------------------------------------------------------------
drop policy if exists "return_evidence_own_insert" on storage.objects;
create policy "return_evidence_own_insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'return-evidence'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.return_requests r
      where r.id::text = (storage.foldername(name))[2]
        and r.user_id = (select auth.uid())
    )
  );

drop policy if exists "return_evidence_own_read" on storage.objects;
create policy "return_evidence_own_read" on storage.objects for select to authenticated
  using (bucket_id = 'return-evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "return_evidence_staff_read" on storage.objects;
create policy "return_evidence_staff_read" on storage.objects for select to authenticated
  using (bucket_id = 'return-evidence' and (public.has_permission('returns.view') or public.has_permission('returns.manage')));

-- ---------------------------------------------------------------------------
-- support-files (private): same pattern, tied to support_requests; staff with support permission read.
-- ---------------------------------------------------------------------------
drop policy if exists "support_files_own_insert" on storage.objects;
create policy "support_files_own_insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'support-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.support_requests s
      where s.id::text = (storage.foldername(name))[2]
        and s.user_id = (select auth.uid())
    )
  );

drop policy if exists "support_files_own_read" on storage.objects;
create policy "support_files_own_read" on storage.objects for select to authenticated
  using (bucket_id = 'support-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "support_files_staff_read" on storage.objects;
create policy "support_files_staff_read" on storage.objects for select to authenticated
  using (bucket_id = 'support-files' and (public.has_permission('support.view') or public.has_permission('support.manage')));

-- No policy at all for anon on any bucket: visitors get public files by URL only (product-images, content-images).

-- END OF FILE
