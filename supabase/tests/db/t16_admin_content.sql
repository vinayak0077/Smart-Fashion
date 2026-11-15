-- @path: supabase/tests/db/t16_admin_content.sql
-- Smart Fashion | Phase 8-J | test t16: admin content functions (permissions; articles, pages, homepage sections, banners and
-- announcement bars: create, edit, list with filters / search / sort, states, scheduling, refused moves, bad links / images / HTML
-- refused, the version check, ordering, safe delete incl. "used in a menu", audit rows).
-- Run in the Supabase SQL Editor AFTER migration 20261111001100_admin_content_rpcs.sql.
-- Development project only. Needs one active staff member who may content.manage (your Owner).
-- Everything is undone at the end: you will see a red error on purpose.
--   Expect the message to start with "ALL 69 CHECKS PASSED". If it starts with "FAILED", copy the WHOLE message to Claude.
-- GUESSES to check if it fails: that has_permission('content.manage') exists, that public.audit_log has actor_id, action, entity_id
-- and accepts the entity types of the content tables, that the touch trigger raises articles.version and content_pages.version,
-- and that public.navigation_menus (key, name) and navigation_items (menu_id, label, link_url) accept the one test menu.
-- Test items all start with "zzt16" and are undone.

create or replace function pg_temp.t16_try(p_sql text) returns text
language plpgsql as $f$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end;
$f$;

create or replace function pg_temp.t16_chk(p_cond boolean, p_label text, p_detail text) returns text
language sql as $f$
  select case when coalesce(p_cond, false) then 'ok' else p_label || ' -> ' || left(coalesce(p_detail, 'null'), 300) end;
$f$;

create or replace function pg_temp.t16_save(p_kind text, p_id uuid, p_data jsonb, p_ver bigint) returns text
language plpgsql as $f$
begin
  return pg_temp.t16_try(format('select public.admin_content_save(%L, %L::uuid, %L::jsonb, %L::bigint)', p_kind, p_id, p_data, p_ver));
end;
$f$;

create or replace function pg_temp.t16_state(p_kind text, p_id uuid, p_to text, p_pub timestamptz, p_ver bigint) returns text
language plpgsql as $f$
begin
  return pg_temp.t16_try(format('select public.admin_content_set_state(%L, %L::uuid, %L, %L::timestamptz, %L::bigint)', p_kind, p_id, p_to, p_pub, p_ver));
end;
$f$;

create or replace function pg_temp.t16_del(p_kind text, p_id uuid, p_ver bigint) returns text
language plpgsql as $f$
begin
  return pg_temp.t16_try(format('select public.admin_content_delete(%L, %L::uuid, %L::bigint)', p_kind, p_id, p_ver));
end;
$f$;

create or replace function pg_temp.t16_ord(p_kind text, p_ids uuid[]) returns text
language plpgsql as $f$
begin
  return pg_temp.t16_try(format('select public.admin_content_reorder(%L, %L::uuid[])', p_kind, p_ids));
end;
$f$;

create or replace function pg_temp.t16_ver(p_kind text, p_id uuid) returns bigint
language sql as $f$
  select (public.admin_content_get(p_kind, p_id) -> 'item' ->> 'version')::bigint;
$f$;

do $t16$
declare
  v_staff  uuid;
  v_non    uuid := gen_random_uuid();
  v_res    text[] := '{}';
  v_err    text;
  v_err2   text;
  v_err3   text;
  v_err4   text;
  v_r      jsonb;
  v_r2     jsonb;
  v_n      integer;
  v_fail   text;
  v_ver    bigint;
  v_ver2   bigint;
  v_ids    text[] := '{}';
  v_future timestamptz := now() + interval '30 days';
  v_art    uuid;
  v_art2   uuid;
  v_art3   uuid;
  v_mart   uuid;
  v_page   uuid;
  v_page2  uuid;
  v_s1     uuid;
  v_s2     uuid;
  v_b1     uuid;
  v_b2     uuid;
  v_bar    uuid;
  v_menu   uuid;
  v_item   uuid;
  v_kind   text;
  v_all    boolean := true;
begin
  select sm.user_id into v_staff
  from public.staff_members sm
  where sm.is_active
    and exists (select 1 from public.role_permissions rp where rp.role_id = sm.role_id and rp.permission_key = 'content.manage')
  limit 1;
  if v_staff is null then
    raise exception 'SKIPPED: no active staff member with content.manage';
  end if;

  -- ===== a person who is NOT staff =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_non, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_err := pg_temp.t16_try('select public.admin_content_list(''article'', ''{}''::jsonb)');
  v_res := v_res || pg_temp.t16_chk(v_err like 'FORBIDDEN%', 'non-staff list refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_try(format('select public.admin_content_get(''article'', %L::uuid)', gen_random_uuid()));
  v_res := v_res || pg_temp.t16_chk(v_err like 'FORBIDDEN%', 'non-staff get refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('article', null, '{"slug":"zzt16-no","title":"zzt16 no"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'FORBIDDEN%', 'non-staff save refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_state('article', gen_random_uuid(), 'published', null, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'FORBIDDEN%', 'non-staff set_state refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_ord('section', array[gen_random_uuid()]);
  v_res := v_res || pg_temp.t16_chk(v_err like 'FORBIDDEN%', 'non-staff reorder refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_del('article', gen_random_uuid(), null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'FORBIDDEN%', 'non-staff delete refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_try(format('select public.admin_content_set_active(%L::uuid, true, null)', gen_random_uuid()));
  v_res := v_res || pg_temp.t16_chk(v_err like 'FORBIDDEN%', 'non-staff set_active refused', coalesce(v_err, 'no error'));

  -- ===== staff with content.manage =====
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'aal', 'aal2', 'role', 'authenticated')::text, true);

  -- ---------- ARTICLES ----------
  v_r := public.admin_content_save('article', null, jsonb_build_object('slug', 'zzt16-a', 'title', 'zzt16 Article A',
           'excerpt', 'short summary', 'body_md', 'Body text of the article A, long enough.', 'label', 'NEW'), null);
  v_art := (v_r ->> 'id')::uuid;
  v_ver := (v_r ->> 'version')::bigint;
  v_ids := v_ids || v_art::text;
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'created')::boolean and v_ver >= 1, 'create article', v_r::text);

  v_r := public.admin_content_get('article', v_art);
  v_res := v_res || pg_temp.t16_chk(v_r -> 'item' ->> 'status' = 'draft' and v_r -> 'item' ->> 'title' = 'zzt16 Article A'
             and v_r -> 'item' ->> 'body_md' is not null and v_r -> 'item' ->> 'label' = 'NEW' and v_r -> 'item' ->> 'author_id' = v_staff::text,
             'one article in full (draft, author)', v_r::text);

  v_err := pg_temp.t16_save('article', null, '{"slug":"zzt16-a","title":"zzt16 dup","body_md":"x"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'duplicate slug refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('article', null, '{"slug":"Bad Slug","title":"zzt16 bad","body_md":"x"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'bad slug refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('article', null, '{"slug":"zzt16-blank","title":"   ","body_md":"x"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'blank title refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('article', null, '{"slug":"zzt16-html","title":"<script>alert(1)</script>","body_md":"x"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'HTML in the title refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('article', null, '{"slug":"zzt16-img","title":"zzt16 img","body_md":"x","cover_image_path":"content/x.jpg"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'cover picture without a description refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('article', null, '{"slug":"zzt16-js","title":"zzt16 js","body_md":"x","cover_image_path":"javascript:alert(1)","cover_alt":"x"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'javascript picture address refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('article', null, '{"slug":"zzt16-label","title":"zzt16 label","body_md":"x","label":"HOT"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'unknown label refused', coalesce(v_err, 'no error'));

  v_err := pg_temp.t16_save('article', v_art, '{"title":"zzt16 changed"}'::jsonb, v_ver + 5);
  v_res := v_res || pg_temp.t16_chk(v_err like 'CONFLICT_VERSION%', 'article save with a wrong version refused', coalesce(v_err, 'no error'));
  v_r2 := public.admin_content_save('article', v_art, '{"title":"zzt16 Article A2"}'::jsonb, v_ver);
  v_r := public.admin_content_get('article', v_art);
  v_res := v_res || pg_temp.t16_chk((v_r2 ->> 'version')::bigint > v_ver and v_r -> 'item' ->> 'title' = 'zzt16 Article A2'
             and v_r -> 'item' ->> 'slug' = 'zzt16-a' and v_r -> 'item' ->> 'body_md' like 'Body text%' and v_r -> 'item' ->> 'status' = 'draft',
             'article edit: version rises, missing fields kept, still draft', v_r2::text || ' / ' || v_r::text);
  v_ver := (v_r2 ->> 'version')::bigint;

  v_r := public.admin_content_save('article', null, '{"slug":"zzt16-empty","title":"zzt16 Empty","body_md":""}'::jsonb, null);
  v_art2 := (v_r ->> 'id')::uuid;
  v_ids := v_ids || v_art2::text;
  v_err := pg_temp.t16_state('article', v_art2, 'published', null, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'publish an article without text refused', coalesce(v_err, 'no error'));

  v_r := public.admin_content_set_state('article', v_art, 'published', null, v_ver);
  v_r2 := public.admin_content_get('article', v_art);
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'changed')::boolean and v_r ->> 'status' = 'published' and not (v_r ->> 'scheduled')::boolean
             and v_r2 -> 'item' ->> 'publish_at' is not null, 'publish an article', v_r::text);
  v_err := pg_temp.t16_state('article', v_art, 'archived', null, 0);
  v_res := v_res || pg_temp.t16_chk(v_err like 'CONFLICT_VERSION%', 'state change with a wrong version refused', coalesce(v_err, 'no error'));
  v_r := public.admin_content_set_state('article', v_art, 'published', null, null);
  v_res := v_res || pg_temp.t16_chk(not (v_r ->> 'changed')::boolean, 'publish again is a no-op', v_r::text);
  v_err := pg_temp.t16_state('article', v_art, 'bogus', null, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'unknown state refused', coalesce(v_err, 'no error'));

  v_r := public.admin_content_save('article', null, '{"slug":"zzt16-later","title":"zzt16 Later","body_md":"Scheduled article body text."}'::jsonb, null);
  v_art3 := (v_r ->> 'id')::uuid;
  v_ids := v_ids || v_art3::text;
  v_r := public.admin_content_set_state('article', v_art3, 'published', v_future, null);
  v_r2 := public.admin_content_list('article', '{"search":"zzt16","filter":"scheduled"}'::jsonb);
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'scheduled')::boolean and (v_r2 ->> 'total')::int = 1 and v_r2 -> 'rows' -> 0 ->> 'id' = v_art3::text
             and (v_r2 -> 'rows' -> 0 ->> 'is_scheduled')::boolean, 'schedule an article for later', v_r::text || ' / ' || left(v_r2::text, 200));

  v_r := public.admin_content_list('article', '{"search":"zzt16"}'::jsonb);
  v_r2 := public.admin_content_list('article', '{"search":"zzt16","filter":"draft"}'::jsonb);
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'total')::int = 3 and (v_r2 ->> 'total')::int = 1 and (v_r -> 'counts' ->> 'all')::int >= 3
             and (v_r -> 'counts' ->> 'published')::int >= 2,
             'article list: search, draft filter, counts', left(v_r::text, 200) || ' / ' || left(v_r2::text, 100));
  v_r2 := public.admin_content_list('article', '{"search":"zzt16","filter":"published"}'::jsonb);
  v_res := v_res || pg_temp.t16_chk((v_r2 ->> 'total')::int = 2, 'article list: published filter', left(v_r2::text, 200));
  v_r := public.admin_content_list('article', '{"search":"zzt16","sort":"title","direction":"asc"}'::jsonb);
  v_r2 := public.admin_content_list('article', '{"search":"zzt16","sort":"title","direction":"asc","page":2,"page_size":1}'::jsonb);
  v_res := v_res || pg_temp.t16_chk(v_r -> 'rows' -> 0 ->> 'title' = 'zzt16 Article A2' and not (v_r -> 'rows' -> 0 ? 'body_md')
             and (v_r2 ->> 'total')::int = 3 and jsonb_array_length(v_r2 -> 'rows') = 1 and v_r2 -> 'rows' -> 0 ->> 'title' = 'zzt16 Empty',
             'article list: sort, paging, no long text in rows', left(v_r::text, 200));
  v_err := pg_temp.t16_try('select public.admin_content_list(''bogus'', ''{}''::jsonb)');
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'list with an unknown kind refused', coalesce(v_err, 'no error'));
  v_r := public.admin_content_list('article', '{"search":"zzt16","filter":"bogus"}'::jsonb);
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'total')::int = 3, 'unknown filter falls back to all', left(v_r::text, 200));

  v_err := pg_temp.t16_del('article', v_art, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'delete a published article refused', coalesce(v_err, 'no error'));
  perform public.admin_content_set_state('article', v_art, 'draft', null, null);
  v_r := public.admin_content_set_state('article', v_art, 'archived', null, null);
  perform public.admin_content_set_state('article', v_art, 'draft', null, null);
  v_r2 := public.admin_content_delete('article', v_art, null);
  v_err := pg_temp.t16_try(format('select public.admin_content_get(''article'', %L::uuid)', v_art));
  v_r := public.admin_content_list('article', '{"search":"zzt16"}'::jsonb);
  v_res := v_res || pg_temp.t16_chk((v_r2 ->> 'deleted')::boolean and v_err like 'NOT_FOUND%' and (v_r ->> 'total')::int = 2,
             'unpublish, archive, back to draft, then delete an article', coalesce(v_err, 'no error') || ' / ' || left(v_r::text, 120));

  -- an article linked from a menu cannot be deleted
  v_r := public.admin_content_save('article', null, '{"slug":"zzt16-menu-art","title":"zzt16 Menu","body_md":"Menu linked article text."}'::jsonb, null);
  v_mart := (v_r ->> 'id')::uuid;
  v_ids := v_ids || v_mart::text;
  execute 'reset role';
  insert into public.navigation_menus (key, name) values ('zzt16menu', 'zzt16 menu') returning id into v_menu;
  insert into public.navigation_items (menu_id, label, link_url) values (v_menu, 'zzt16 link', '/articles/zzt16-menu-art') returning id into v_item;
  execute 'set local role authenticated';
  v_err := pg_temp.t16_del('article', v_mart, null);
  execute 'reset role';
  delete from public.navigation_items where id = v_item;
  delete from public.navigation_menus where id = v_menu;
  execute 'set local role authenticated';
  v_r := public.admin_content_delete('article', v_mart, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%' and (v_r ->> 'deleted')::boolean,
             'an article linked from a menu cannot be deleted, until the link is gone', coalesce(v_err, 'no error'));

  -- ---------- CONTENT PAGES ----------
  v_r := public.admin_content_save('page', null, '{"slug":"zzt16-policy","kind":"policy","title":"zzt16 Policy","body_md":"Policy text that is long enough."}'::jsonb, null);
  v_page := (v_r ->> 'id')::uuid;
  v_ver := (v_r ->> 'version')::bigint;
  v_ids := v_ids || v_page::text;
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'created')::boolean and public.admin_content_get('page', v_page) -> 'item' ->> 'kind' = 'policy',
             'create a policy page', v_r::text);
  v_err := pg_temp.t16_save('page', null, '{"slug":"zzt16-weird","kind":"weird","title":"zzt16 weird","body_md":"x"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'unknown page kind refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('page', null, '{"slug":"zzt16-policy","title":"zzt16 dup","body_md":"x"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'duplicate page slug refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('page', v_page, '{"title":"zzt16 Policy 2"}'::jsonb, v_ver + 5);
  v_res := v_res || pg_temp.t16_chk(v_err like 'CONFLICT_VERSION%', 'page save with a wrong version refused', coalesce(v_err, 'no error'));
  v_r := public.admin_content_set_state('page', v_page, 'published', null, null);
  v_err := pg_temp.t16_del('page', v_page, null);
  v_res := v_res || pg_temp.t16_chk(v_r ->> 'status' = 'published' and v_err like 'VALIDATION_FAILED%', 'publish a page; a published page cannot be deleted',
             v_r::text || ' / ' || coalesce(v_err, 'no error'));
  v_r := public.admin_content_save('page', null, '{"slug":"zzt16-nobody","title":"zzt16 No body"}'::jsonb, null);
  v_page2 := (v_r ->> 'id')::uuid;
  v_ids := v_ids || v_page2::text;
  v_err := pg_temp.t16_state('page', v_page2, 'published', null, null);
  v_err2 := pg_temp.t16_state('page', v_page2, 'published', v_future, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%' and v_err2 like 'VALIDATION_FAILED%',
             'a page without text cannot be published; only articles can be scheduled', coalesce(v_err, 'no error') || ' / ' || coalesce(v_err2, 'no error'));

  -- ---------- HOMEPAGE SECTIONS ----------
  v_r := public.admin_content_save('section', null, jsonb_build_object('type', 'hero', 'config', jsonb_build_object(
           'heading', 'zzt16 Hero', 'cta_label', 'Shop', 'cta_url', '/shop', 'image_url', 'content/hero.jpg',
           'image_alt', 'A man in a long coat',
           'images', jsonb_build_object('desktop', 'brand/hero-desktop.jpg', 'mobile', 'brand/hero-mobile.jpg'))), null);
  v_s1 := (v_r ->> 'id')::uuid;
  v_ids := v_ids || v_s1::text;
  v_r2 := public.admin_content_get('section', v_s1);
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'created')::boolean and v_r2 -> 'item' -> 'config' ->> 'heading' = 'zzt16 Hero'
             and v_r2 -> 'item' -> 'config' -> 'images' ->> 'mobile' is not null and (v_r2 -> 'item' ->> 'sort_order')::int > 0
             and v_r2 -> 'item' ->> 'status' = 'draft',
             'create a hero section (images object, picture description with spaces)', v_r::text || ' / ' || left(v_r2::text, 200));
  v_err := pg_temp.t16_save('section', null, '{"type":"weird","config":{}}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'unknown section type refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('section', null, '{"type":"hero","config":{"cta_url":"javascript:alert(1)"}}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'javascript button link refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('section', null, '{"type":"hero","config":{"heading":"<b>Hi</b>"}}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'HTML in a section heading refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('section', null, '{"type":"hero","config":{"extra":{"a":1}}}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'a nested setting (not images) refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('section', null, '{"type":"banner","config":{"image_url":"javascript:x"}}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'unsafe section picture address refused', coalesce(v_err, 'no error'));

  v_r := public.admin_content_save('section', null, '{"type":"new_arrivals","config":{"heading":"zzt16 New","limit":8}}'::jsonb, null);
  v_s2 := (v_r ->> 'id')::uuid;
  v_ids := v_ids || v_s2::text;
  v_r := public.admin_content_set_state('section', v_s1, 'published', null, null);
  v_ver := pg_temp.t16_ver('section', v_s1);
  v_r2 := public.admin_content_save('section', v_s1, '{"type":"hero","config":{"heading":"zzt16 Hero 2"}}'::jsonb, v_ver);
  v_res := v_res || pg_temp.t16_chk(v_r ->> 'status' = 'published' and public.admin_content_get('section', v_s1) -> 'item' ->> 'status' = 'published'
             and public.admin_content_get('section', v_s1) -> 'item' -> 'config' ->> 'heading' = 'zzt16 Hero 2',
             'publish a section; saving it keeps it published', v_r::text);
  v_err := pg_temp.t16_save('section', v_s1, '{"type":"hero","config":{"heading":"zzt16 Hero 3"}}'::jsonb, 1);
  v_res := v_res || pg_temp.t16_chk(v_err like 'CONFLICT_VERSION%', 'section save with a wrong version refused', coalesce(v_err, 'no error'));

  v_err := pg_temp.t16_ord('section', array[v_s2, v_s1]);
  v_res := v_res || pg_temp.t16_chk(v_err is null
             and (public.admin_content_get('section', v_s2) -> 'item' ->> 'sort_order')::int < (public.admin_content_get('section', v_s1) -> 'item' ->> 'sort_order')::int,
             'reorder sections', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_ord('section', array[v_s2, gen_random_uuid()]);
  v_err2 := pg_temp.t16_ord('section', array[v_s2, v_s2]);
  v_err3 := pg_temp.t16_ord('section', '{}'::uuid[]);
  v_err4 := pg_temp.t16_ord('article', array[v_s2]);
  v_res := v_res || pg_temp.t16_chk(v_err like 'NOT_FOUND%' and v_err2 like 'VALIDATION_FAILED%' and v_err3 like 'VALIDATION_FAILED%' and v_err4 like 'VALIDATION_FAILED%',
             'reorder refused for an unknown id, a repeated id, an empty list and articles',
             coalesce(v_err, 'no error') || ' / ' || coalesce(v_err2, 'no error') || ' / ' || coalesce(v_err3, 'no error') || ' / ' || coalesce(v_err4, 'no error'));

  v_err := pg_temp.t16_del('section', v_s1, null);
  perform public.admin_content_set_state('section', v_s1, 'draft', null, null);
  v_r := public.admin_content_delete('section', v_s1, null);
  v_r2 := public.admin_content_delete('section', v_s2, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%' and (v_r ->> 'deleted')::boolean and (v_r2 ->> 'deleted')::boolean,
             'a published section cannot be deleted; after unpublishing it can', coalesce(v_err, 'no error'));

  -- ---------- BANNERS ----------
  v_r := public.admin_content_save('banner', null, '{"placement":"zzt16_home","title":"zzt16 Banner"}'::jsonb, null);
  v_b1 := (v_r ->> 'id')::uuid;
  v_ids := v_ids || v_b1::text;
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'created')::boolean and public.admin_content_get('banner', v_b1) -> 'item' ->> 'placement' = 'zzt16_home',
             'create a banner', v_r::text);
  v_err := pg_temp.t16_save('banner', null, '{"placement":"zzt16_home","title":"zzt16 x","image_path":"content/b.jpg"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'banner picture without a description refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_state('banner', v_b1, 'published', null, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'publish a banner without a picture refused', coalesce(v_err, 'no error'));
  v_ver := pg_temp.t16_ver('banner', v_b1);
  perform public.admin_content_save('banner', v_b1, '{"image_path":"content/b.jpg","alt_text":"Sale banner","link_url":"/sale"}'::jsonb, v_ver);
  v_r := public.admin_content_set_state('banner', v_b1, 'published', null, null);
  v_res := v_res || pg_temp.t16_chk(v_r ->> 'status' = 'published', 'add a picture, then publish the banner', v_r::text);

  v_err  := pg_temp.t16_save('banner', null, '{"placement":"zzt16_home","title":"zzt16 l1","link_url":"//evil.com"}'::jsonb, null);
  v_err2 := pg_temp.t16_save('banner', null, '{"placement":"zzt16_home","title":"zzt16 l2","link_url":"http://x.com"}'::jsonb, null);
  v_err3 := pg_temp.t16_save('banner', null, '{"placement":"zzt16_home","title":"zzt16 l3","link_url":"javascript:alert(1)"}'::jsonb, null);
  v_err4 := pg_temp.t16_save('banner', null, '{"placement":"zzt16_home","title":"zzt16 l4","link_url":"/a b"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%' and v_err2 like 'VALIDATION_FAILED%' and v_err3 like 'VALIDATION_FAILED%' and v_err4 like 'VALIDATION_FAILED%',
             'unsafe banner links refused (//, http, javascript, space)',
             coalesce(v_err, 'ok?') || ' / ' || coalesce(v_err2, 'ok?') || ' / ' || coalesce(v_err3, 'ok?') || ' / ' || coalesce(v_err4, 'ok?'));
  v_err := pg_temp.t16_state('banner', v_b1, 'published', v_future, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'a banner cannot be scheduled (only articles)', coalesce(v_err, 'no error'));

  v_r := public.admin_content_save('banner', null, jsonb_build_object('placement', 'zzt16_home', 'title', 'zzt16 B2',
           'image_path', 'content/b2.jpg', 'alt_text', 'B2 banner', 'unpublish_at', now() - interval '1 hour'), null);
  v_b2 := (v_r ->> 'id')::uuid;
  v_ids := v_ids || v_b2::text;
  v_err := pg_temp.t16_state('banner', v_b2, 'published', null, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'publish a banner whose end time has passed refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_ord('banner', array[v_b2, v_b1]);
  v_res := v_res || pg_temp.t16_chk(v_err is null
             and (public.admin_content_get('banner', v_b2) -> 'item' ->> 'sort_order')::int < (public.admin_content_get('banner', v_b1) -> 'item' ->> 'sort_order')::int,
             'reorder banners', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_state('announcement', v_b1, 'published', null, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'set_state refuses the announcement kind', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_del('banner', v_b1, null);
  v_r := public.admin_content_delete('banner', v_b2, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%' and (v_r ->> 'deleted')::boolean,
             'a published banner cannot be deleted; a draft one can', coalesce(v_err, 'no error'));

  -- ---------- ANNOUNCEMENT BARS ----------
  v_r := public.admin_content_save('announcement', null, '{"message":"zzt16 Sale on now","link_url":"/sale"}'::jsonb, null);
  v_bar := (v_r ->> 'id')::uuid;
  v_ids := v_ids || v_bar::text;
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'created')::boolean and (public.admin_content_get('announcement', v_bar) -> 'item' ->> 'is_active')::boolean,
             'create an announcement bar (on)', v_r::text);
  v_err := pg_temp.t16_save('announcement', null, '{"message":"   "}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'empty announcement message refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('announcement', null, '{"message":"zzt16 x","starts_at":"2030-01-02T00:00:00Z","ends_at":"2030-01-01T00:00:00Z"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'end before start refused', coalesce(v_err, 'no error'));
  v_err := pg_temp.t16_save('announcement', null, '{"message":"zzt16 y","link_url":"javascript:alert(1)"}'::jsonb, null);
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%', 'javascript announcement link refused', coalesce(v_err, 'no error'));

  v_r := public.admin_content_set_active(v_bar, false, null);
  v_r2 := public.admin_content_set_active(v_bar, false, null);
  v_res := v_res || pg_temp.t16_chk((v_r ->> 'changed')::boolean and not (v_r ->> 'is_active')::boolean and not (v_r2 ->> 'changed')::boolean,
             'switch a bar off; again is a no-op', v_r::text || ' / ' || v_r2::text);
  v_ver := pg_temp.t16_ver('announcement', v_bar);
  v_err := pg_temp.t16_try(format('select public.admin_content_set_active(%L::uuid, true, %L::bigint)', v_bar, v_ver - 1000000));
  v_res := v_res || pg_temp.t16_chk(v_err like 'CONFLICT_VERSION%', 'switch with a wrong version refused', coalesce(v_err, 'no error'));
  perform public.admin_content_set_active(v_bar, true, null);
  v_err := pg_temp.t16_del('announcement', v_bar, null);
  perform public.admin_content_set_active(v_bar, false, null);
  v_r := public.admin_content_delete('announcement', v_bar, null);
  v_err2 := pg_temp.t16_try(format('select public.admin_content_get(''announcement'', %L::uuid)', v_bar));
  v_res := v_res || pg_temp.t16_chk(v_err like 'VALIDATION_FAILED%' and (v_r ->> 'deleted')::boolean and v_err2 like 'NOT_FOUND%',
             'a bar that is on cannot be deleted; off, it can', coalesce(v_err, 'no error') || ' / ' || coalesce(v_err2, 'no error'));

  -- ---------- every kind lists ----------
  foreach v_kind in array array['article', 'page', 'section', 'banner', 'announcement'] loop
    v_r := public.admin_content_list(v_kind, '{}'::jsonb);
    if jsonb_typeof(v_r -> 'rows') <> 'array' or (v_r ->> 'total') is null or (v_r -> 'counts' ->> 'all') is null then
      v_all := false;
    end if;
  end loop;
  v_res := v_res || pg_temp.t16_chk(v_all, 'all five kinds can be listed', 'a list had no rows, total or counts');

  -- ===== audit rows (read as the database owner) =====
  execute 'reset role';
  select count(*) into v_n from public.audit_log a where a.actor_id = v_staff and a.entity_id::text = any (v_ids);
  v_res := v_res || pg_temp.t16_chk(v_n >= 25, 'audit rows (expected 25 or more)', 'found ' || v_n::text);
  select count(distinct a.action) into v_n from public.audit_log a
   where a.actor_id = v_staff and a.entity_id::text = any (v_ids)
     and a.action in ('content_created', 'content_updated', 'content_state_changed', 'content_deleted', 'content_reordered');
  v_res := v_res || pg_temp.t16_chk(v_n = 5, 'audit: created, updated, state changed, deleted and reordered all present', 'found ' || v_n::text || ' of 5 kinds');

  select string_agg(x.i::text || ' ' || x.r, '; ') into v_fail
  from unnest(v_res) with ordinality as x(r, i) where x.r <> 'ok';
  if v_fail is not null then
    raise exception 'FAILED: % (of % checks)', v_fail, cardinality(v_res);
  end if;
  raise exception 'ALL % CHECKS PASSED (this error is on purpose: it undoes the test data)', cardinality(v_res);
end;
$t16$;

-- END OF FILE
