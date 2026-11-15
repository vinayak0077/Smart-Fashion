-- @path: supabase/migrations/20261111001100_admin_content_rpcs.sql
-- Smart Fashion | Phase 8-J | content management for the admin (PART 7 section 9, D14, D35)
-- Browser-callable, permission-checked functions (content.manage + verified second factor, both inside has_permission).
-- p_kind is one of: article | page | section | banner | announcement.
--   admin_content_list(p_kind, p_query jsonb)                    -> { total, counts, rows }
--   admin_content_get(p_kind, p_id)                              -> { item }
--   admin_content_save(p_kind, p_id, p_data, p_expected_version) -> { id, kind, created, version }   (p_id null = create)
--   admin_content_set_state(p_kind, p_id, p_to, p_publish_at, p_expected_version)
--                                                                -> { id, kind, from_status, status, changed, scheduled, version }
--   admin_content_set_active(p_id, p_active, p_expected_version) -> { id, is_active, changed, version }   (announcement bars)
--   admin_content_reorder(p_kind, p_ids uuid[])                  -> { kind, count }   (section | banner | announcement)
--   admin_content_delete(p_kind, p_id, p_expected_version)       -> { id, kind, deleted }
-- Field names in p_data are the REAL column names:
--   article:      slug, title, excerpt, body_md, cover_image_path, cover_alt, label, featured_rank, seo_title, seo_description
--   page:         slug, kind (policy|info), title, body_md, seo_title, seo_description
--   section:      type (hero|exploring|featured_collection|banner|new_arrivals), config (object), sort_order
--   banner:       placement, title, image_path, alt_text, link_url, unpublish_at, sort_order
--   announcement: message, link_url, is_active, starts_at, ends_at, sort_order
-- Rules:
--   * States: draft / published / archived. Moves: draft -> published | archived; published -> draft | archived;
--     archived -> draft | published. "Unpublish" = move to draft. Save never changes the state (new items start as draft).
--   * Scheduling (D22): only an ARTICLE can be published with a future time; it is stored as published + publish_at in the
--     future and the storefront hides it until then. "Scheduled" is worked out (is_scheduled), never stored.
--   * Publishing needs: article/page a non-empty body; section an allowed type; banner an image.
--   * Bodies are Markdown (D14) and are stored as typed; the storefront renders them through the sanitiser. Short text
--     fields (title, message, alt text, labels, SEO) refuse anything that looks like an HTML tag.
--   * Links: a site path starting with "/" (not "//") or an https address; no spaces, no backslash.
--     Images: an https address or a storage path (letters, digits, _ . / -); no "..".
--   * Section config is checked for SHAPE only (text, number, yes/no or a short list; links and images checked; no HTML).
--     The hero "images" setting may be a small object of picture addresses (kept as the admin form found it).
--     Keys ending in image / image_url / image_path are checked as picture addresses, keys ending in href / url / link as links.
--   * Articles and pages carry a version column (bumped by the touch trigger). The other tables have none: their
--     "version" is the updated_at time in microseconds, compared on every edit (D35), like admin_review_moderate.
--   * Delete: articles and pages are soft-deleted (deleted_at), only when not published and not used in a menu.
--     Sections, banners and announcement bars are removed for good, only when not published / not switched on.
--   * Every change writes one audit row (entity_type = table name).
-- Errors start with FORBIDDEN, NOT_FOUND, VALIDATION_FAILED or CONFLICT_VERSION.
-- ASSUMED, unchecked: has_permission('content.manage') exists; audit_log columns actor_id, action, entity_type,
--   entity_id, summary accept entity types articles, content_pages, homepage_sections, banners, announcement_bars;
--   attach_touch_trigger(..., true) raises articles.version and content_pages.version on every update.

-- ---------------------------------------------------------------------------
-- Small private helpers
-- ---------------------------------------------------------------------------
create or replace function private.content_link_ok(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is null
      or (length(p) <= 500
          and p !~ '[[:space:][:cntrl:]\\]'
          and p ~ '^(/[^/]|/$|https://[^/])');
$$;

create or replace function private.content_image_ok(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is null
      or (length(p) <= 500
          and p !~ '[[:space:][:cntrl:]\\]'
          and p !~ '\.\.'
          and (p ~ '^https://[^/]' or p ~ '^[A-Za-z0-9][A-Za-z0-9_./-]*$'));
$$;

-- Reads one text field of the payload. Missing key = keep the old value. Empty or null = null.
create or replace function private.content_pick(
  p_data  jsonb,
  p_key   text,
  p_old   text,
  p_max   integer,
  p_label text,
  p_plain boolean default true
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if p_data is null or not (p_data ? p_key) then
    return p_old;
  end if;
  if jsonb_typeof(p_data -> p_key) not in ('string', 'null') then
    raise exception 'VALIDATION_FAILED: % must be text', p_label using errcode = '22023';
  end if;
  v := nullif(btrim(p_data ->> p_key), '');
  if v is null then
    return null;
  end if;
  if length(v) > p_max then
    raise exception 'VALIDATION_FAILED: % can have at most % characters', p_label, p_max using errcode = '22023';
  end if;
  if p_plain and v ~ '<[A-Za-z/!?]' then
    raise exception 'VALIDATION_FAILED: % cannot contain HTML', p_label using errcode = '22023';
  end if;
  return v;
end;
$$;

-- Returns null when the section settings look fine, otherwise a plain-words problem.
create or replace function private.content_config_problem(p_config jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  r record;
  n record;
  t text;
  v text;
begin
  if p_config is null or jsonb_typeof(p_config) <> 'object' then
    return 'the section settings must be an object';
  end if;
  if (select count(*) from jsonb_object_keys(p_config)) > 20 then
    return 'too many settings (at most 20)';
  end if;
  for r in select e.key, e.value from jsonb_each(p_config) e loop
    if r.key !~ '^[a-z][a-z0-9_]{0,39}$' then
      return 'a setting name is not allowed: ' || left(r.key, 40);
    end if;
    t := jsonb_typeof(r.value);
    if t = 'object' then
      -- Only the hero "images" setting may hold an object: small, one level of text values (pictures and their descriptions).
      if r.key <> 'images' then
        return 'setting "' || r.key || '" must be text, a number, yes/no or a short list';
      end if;
      if (select count(*) from jsonb_object_keys(r.value)) > 12 then
        return 'setting "images" has too many entries (at most 12)';
      end if;
      for n in select e2.key, e2.value from jsonb_each(r.value) e2 loop
        if n.key !~ '^[a-z][a-z0-9_]{0,39}$' then
          return 'a name inside "images" is not allowed: ' || left(n.key, 40);
        end if;
        if jsonb_typeof(n.value) = 'object' then
          if exists (select 1 from jsonb_each(n.value) e3
                     where jsonb_typeof(e3.value) not in ('string', 'number', 'boolean', 'null')
                        or e3.key !~ '^[a-z][a-z0-9_]{0,39}$'
                        or (jsonb_typeof(e3.value) = 'string'
                            and (length(e3.value #>> '{}') > 500
                                 or (e3.value #>> '{}') ~ '<[A-Za-z/!?]'
                                 or (e3.key ~ '(^|_)(src|url|path|image)$' and not private.content_image_ok(e3.value #>> '{}'))))) then
            return 'an entry inside "images" is not allowed';
          end if;
        elsif jsonb_typeof(n.value) = 'string' then
          if length(n.value #>> '{}') > 500 or (n.value #>> '{}') ~ '<[A-Za-z/!?]'
             or (n.key !~ '(alt|caption|text|title)' and not private.content_image_ok(n.value #>> '{}')) then
            return 'an entry inside "images" is not a safe picture address';
          end if;
        elsif jsonb_typeof(n.value) <> 'null' then
          return 'an entry inside "images" is not allowed';
        end if;
      end loop;
    elsif t = 'array' then
      if jsonb_array_length(r.value) > 12 then
        return 'setting "' || r.key || '" has too many items (at most 12)';
      end if;
      if exists (select 1 from jsonb_array_elements(r.value) a
                 where jsonb_typeof(a) in ('object', 'array')
                    or (jsonb_typeof(a) = 'string' and (length(a #>> '{}') > 120 or (a #>> '{}') ~ '<[A-Za-z/!?]'))) then
        return 'setting "' || r.key || '" has an item that is not allowed';
      end if;
    elsif t = 'string' then
      v := r.value #>> '{}';
      if length(v) > 500 then
        return 'setting "' || r.key || '" is too long (at most 500 characters)';
      end if;
      if v ~ '<[A-Za-z/!?]' then
        return 'setting "' || r.key || '" cannot contain HTML';
      end if;
      if v <> '' then
        if r.key ~ '(^|_)image(_url|_path)?$' then
          if not private.content_image_ok(v) then
            return 'setting "' || r.key || '" is not a safe image address';
          end if;
        elsif r.key ~ '(^|_)(href|url|link)$' then
          if not private.content_link_ok(v) then
            return 'setting "' || r.key || '" must be a site path starting with / or an https address';
          end if;
        end if;
      end if;
    end if;
  end loop;
  return null;
end;
$$;

revoke all on function private.content_link_ok(text) from public, anon, authenticated;
revoke all on function private.content_image_ok(text) from public, anon, authenticated;
revoke all on function private.content_pick(jsonb, text, text, integer, text, boolean) from public, anon, authenticated;
revoke all on function private.content_config_problem(jsonb) from public, anon, authenticated;

-- One audit row per change (staff only table).
create or replace function private.content_audit(p_action text, p_entity text, p_id uuid, p_summary jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, entity_type, entity_id, summary)
  values (auth.uid(), p_action, p_entity, p_id, p_summary);
end;
$$;
revoke all on function private.content_audit(text, text, uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- List views (no long bodies). Every view has the same common columns:
-- id, title, slug, status, publish_at, sort_order, updated_at, created_at, version, is_scheduled
-- ---------------------------------------------------------------------------
create or replace view private.admin_content_article_v as
select a.id, a.title, a.slug, a.status, a.publish_at, 0 as sort_order, a.updated_at, a.created_at,
       a.version::bigint as version,
       (a.status = 'published' and a.publish_at is not null and a.publish_at > now()) as is_scheduled,
       a.excerpt, a.cover_image_path, a.cover_alt, a.label, a.featured_rank, a.seo_title, a.seo_description
from public.articles a
where a.deleted_at is null;

create or replace view private.admin_content_page_v as
select p.id, p.title, p.slug, p.status, p.publish_at, 0 as sort_order, p.updated_at, p.created_at,
       p.version::bigint as version,
       (p.status = 'published' and p.publish_at is not null and p.publish_at > now()) as is_scheduled,
       p.kind, p.seo_title, p.seo_description
from public.content_pages p
where p.deleted_at is null;

create or replace view private.admin_content_section_v as
select s.id,
       coalesce(nullif(s.config ->> 'title', ''), nullif(s.config ->> 'heading', ''),
                initcap(replace(s.type, '_', ' '))) as title,
       null::text as slug, s.status, s.publish_at, s.sort_order, s.updated_at, s.created_at,
       (extract(epoch from s.updated_at) * 1000000)::bigint as version,
       (s.status = 'published' and s.publish_at is not null and s.publish_at > now()) as is_scheduled,
       s.type, s.config
from public.homepage_sections s;

create or replace view private.admin_content_banner_v as
select b.id, coalesce(nullif(b.title, ''), 'Banner') as title, null::text as slug, b.status, b.publish_at,
       b.sort_order, b.updated_at, b.created_at,
       (extract(epoch from b.updated_at) * 1000000)::bigint as version,
       (b.status = 'published' and b.publish_at is not null and b.publish_at > now()) as is_scheduled,
       b.placement, b.image_path, b.alt_text, b.link_url, b.unpublish_at,
       (b.unpublish_at is not null and b.unpublish_at <= now()) as is_expired
from public.banners b;

create or replace view private.admin_content_announcement_v as
select n.id, n.message as title, null::text as slug,
       case when n.is_active then 'active' else 'inactive' end as status,
       n.starts_at as publish_at, n.sort_order, n.updated_at, n.created_at,
       (extract(epoch from n.updated_at) * 1000000)::bigint as version,
       (n.is_active and n.starts_at is not null and n.starts_at > now()) as is_scheduled,
       n.message, n.link_url, n.is_active, n.starts_at, n.ends_at,
       (n.ends_at is not null and n.ends_at <= now()) as is_expired
from public.announcement_bars n;

revoke all on private.admin_content_article_v from public, anon, authenticated;
revoke all on private.admin_content_page_v from public, anon, authenticated;
revoke all on private.admin_content_section_v from public, anon, authenticated;
revoke all on private.admin_content_banner_v from public, anon, authenticated;
revoke all on private.admin_content_announcement_v from public, anon, authenticated;

-- ---------------------------------------------------------------------------
create or replace function public.admin_content_list(p_kind text, p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind   text    := lower(btrim(coalesce(p_kind, '')));
  v_q      jsonb   := coalesce(p_query, '{}'::jsonb);
  v_search text    := left(btrim(coalesce(v_q ->> 'search', '')), 80);
  v_filter text    := lower(coalesce(v_q ->> 'filter', 'all'));
  v_sort   text    := coalesce(v_q ->> 'sort', 'updated_at');
  v_dir    text    := case when lower(coalesce(v_q ->> 'direction', 'desc')) = 'asc' then 'asc' else 'desc' end;
  v_page   integer := greatest(coalesce(nullif(v_q ->> 'page', '')::integer, 1), 1);
  v_size   integer := least(greatest(coalesce(nullif(v_q ->> 'page_size', '')::integer, 25), 1), 200);
  v_view   text;
  v_like   text;
  v_order  text;
  v_total  integer;
  v_rows   jsonb;
  v_counts jsonb;
begin
  if not public.has_permission('content.manage') then
    raise exception 'FORBIDDEN: you cannot manage content' using errcode = '42501';
  end if;
  v_view := case v_kind
    when 'article'      then 'private.admin_content_article_v'
    when 'page'         then 'private.admin_content_page_v'
    when 'section'      then 'private.admin_content_section_v'
    when 'banner'       then 'private.admin_content_banner_v'
    when 'announcement' then 'private.admin_content_announcement_v'
    else null end;
  if v_view is null then
    raise exception 'VALIDATION_FAILED: choose article, page, section, banner or announcement' using errcode = '22023';
  end if;
  if v_kind = 'announcement' then
    if v_filter not in ('all', 'active', 'inactive', 'scheduled') then v_filter := 'all'; end if;
  else
    if v_filter not in ('all', 'draft', 'published', 'archived', 'scheduled') then v_filter := 'all'; end if;
  end if;
  v_order := case v_sort
    when 'title'      then 'lower(b.title)'
    when 'status'     then 'b.status'
    when 'publish_at' then 'b.publish_at'
    when 'sort_order' then 'b.sort_order'
    else 'b.updated_at' end;
  v_like := '%' || replace(replace(replace(lower(v_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';

  execute format($f$
    select count(*) from %s b
    where ($1 = 'all' or b.status = $1 or ($1 = 'scheduled' and b.is_scheduled))
      and ($2 = '' or lower(b.title) like $3 or lower(coalesce(b.slug, '')) like $3)
  $f$, v_view)
  into v_total
  using v_filter, v_search, v_like;

  execute format($f$
    select coalesce(jsonb_agg(to_jsonb(t) - 'rn' order by t.rn), '[]'::jsonb)
    from (
      select b.*, row_number() over (order by %s %s nulls last, b.updated_at desc, b.id) as rn
      from %s b
      where ($1 = 'all' or b.status = $1 or ($1 = 'scheduled' and b.is_scheduled))
        and ($2 = '' or lower(b.title) like $3 or lower(coalesce(b.slug, '')) like $3)
    ) t
    where t.rn > $4 and t.rn <= $5
  $f$, v_order, v_dir, v_view)
  into v_rows
  using v_filter, v_search, v_like, (v_page - 1) * v_size, v_page * v_size;

  execute format($f$
    select jsonb_build_object(
      'all',       count(*),
      'draft',     count(*) filter (where b.status = 'draft'),
      'published', count(*) filter (where b.status = 'published'),
      'archived',  count(*) filter (where b.status = 'archived'),
      'active',    count(*) filter (where b.status = 'active'),
      'inactive',  count(*) filter (where b.status = 'inactive'),
      'scheduled', count(*) filter (where b.is_scheduled))
    from %s b
  $f$, v_view)
  into v_counts;

  return jsonb_build_object('total', v_total, 'counts', v_counts, 'rows', v_rows);
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.admin_content_get(p_kind text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_item jsonb;
begin
  if not public.has_permission('content.manage') then
    raise exception 'FORBIDDEN: you cannot manage content' using errcode = '42501';
  end if;
  if v_kind = 'article' then
    select to_jsonb(a) - 'deleted_at' into v_item from public.articles a where a.id = p_id and a.deleted_at is null;
  elsif v_kind = 'page' then
    select to_jsonb(p) - 'deleted_at' into v_item from public.content_pages p where p.id = p_id and p.deleted_at is null;
  elsif v_kind = 'section' then
    select to_jsonb(s) || jsonb_build_object('version', (extract(epoch from s.updated_at) * 1000000)::bigint)
      into v_item from public.homepage_sections s where s.id = p_id;
  elsif v_kind = 'banner' then
    select to_jsonb(b) || jsonb_build_object('version', (extract(epoch from b.updated_at) * 1000000)::bigint)
      into v_item from public.banners b where b.id = p_id;
  elsif v_kind = 'announcement' then
    select to_jsonb(n) || jsonb_build_object('version', (extract(epoch from n.updated_at) * 1000000)::bigint)
      into v_item from public.announcement_bars n where n.id = p_id;
  else
    raise exception 'VALIDATION_FAILED: choose article, page, section, banner or announcement' using errcode = '22023';
  end if;
  if v_item is null then
    raise exception 'NOT_FOUND: item not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('item', v_item);
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.admin_content_save(
  p_kind             text,
  p_id               uuid,
  p_data             jsonb,
  p_expected_version bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind   text  := lower(btrim(coalesce(p_kind, '')));
  v_data   jsonb := coalesce(p_data, '{}'::jsonb);
  v_a      public.articles;
  v_p      public.content_pages;
  v_s      public.homepage_sections;
  v_b      public.banners;
  v_n      public.announcement_bars;
  v_slug   text;
  v_title  text;
  v_excerpt text;
  v_body   text;
  v_img    text;
  v_alt    text;
  v_label  text;
  v_rank   integer;
  v_seo_t  text;
  v_seo_d  text;
  v_pkind  text;
  v_type   text;
  v_config jsonb;
  v_problem text;
  v_place  text;
  v_link   text;
  v_msg    text;
  v_sort   integer;
  v_start  timestamptz;
  v_end    timestamptz;
  v_active boolean;
  v_id     uuid;
  v_ver    bigint;
  v_upd    timestamptz;
begin
  if not public.has_permission('content.manage') then
    raise exception 'FORBIDDEN: you cannot manage content' using errcode = '42501';
  end if;
  if jsonb_typeof(v_data) <> 'object' then
    raise exception 'VALIDATION_FAILED: the form data must be an object' using errcode = '22023';
  end if;

  -- ===================== ARTICLE =====================
  if v_kind = 'article' then
    if p_id is not null then
      select * into v_a from public.articles a where a.id = p_id and a.deleted_at is null for update;
      if not found then
        raise exception 'NOT_FOUND: article not found' using errcode = 'P0002';
      end if;
      if p_expected_version is not null and p_expected_version <> v_a.version then
        raise exception 'CONFLICT_VERSION: this article was changed by someone else, please reload' using errcode = '40001';
      end if;
    end if;
    v_slug    := lower(private.content_pick(v_data, 'slug', v_a.slug, 120, 'The address (slug)'));
    v_title   := private.content_pick(v_data, 'title', v_a.title, 200, 'The title');
    v_excerpt := private.content_pick(v_data, 'excerpt', v_a.excerpt, 400, 'The summary');
    v_body    := coalesce(private.content_pick(v_data, 'body_md', v_a.body_md, 100000, 'The body', false), '');
    v_img     := private.content_pick(v_data, 'cover_image_path', v_a.cover_image_path, 500, 'The cover image', false);
    v_alt     := private.content_pick(v_data, 'cover_alt', v_a.cover_alt, 200, 'The cover image description');
    v_label   := upper(private.content_pick(v_data, 'label', v_a.label, 20, 'The label'));
    v_seo_t   := private.content_pick(v_data, 'seo_title', v_a.seo_title, 160, 'The SEO title');
    v_seo_d   := private.content_pick(v_data, 'seo_description', v_a.seo_description, 320, 'The SEO description');
    v_rank    := case when v_data ? 'featured_rank' then nullif(btrim(v_data ->> 'featured_rank'), '')::integer
                      else v_a.featured_rank end;
    if v_slug is null or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
      raise exception 'VALIDATION_FAILED: the address (slug) can only have lowercase letters, numbers and single dashes' using errcode = '22023';
    end if;
    if v_title is null then
      raise exception 'VALIDATION_FAILED: write a title' using errcode = '22023';
    end if;
    if not private.content_image_ok(v_img) then
      raise exception 'VALIDATION_FAILED: the cover image must be an https address or a storage path' using errcode = '22023';
    end if;
    if v_img is not null and v_alt is null then
      raise exception 'VALIDATION_FAILED: describe the cover image (alt text)' using errcode = '22023';
    end if;
    if v_img is null then v_alt := null; end if;
    if v_label is not null and v_label not in ('NEW', 'TRENDING', 'EDITORS_PICK') then
      raise exception 'VALIDATION_FAILED: label must be NEW, TRENDING or EDITORS_PICK' using errcode = '22023';
    end if;
    if v_rank is not null and v_rank < 0 then
      raise exception 'VALIDATION_FAILED: the featured position cannot be negative' using errcode = '22023';
    end if;
    if p_id is null then
      insert into public.articles (slug, title, excerpt, body_md, cover_image_path, cover_alt, label, featured_rank,
                                   seo_title, seo_description, author_id)
      values (v_slug, v_title, v_excerpt, v_body, v_img, v_alt, v_label, v_rank, v_seo_t, v_seo_d, auth.uid())
      returning id, version into v_id, v_ver;
    else
      update public.articles a
         set slug = v_slug, title = v_title, excerpt = v_excerpt, body_md = v_body, cover_image_path = v_img,
             cover_alt = v_alt, label = v_label, featured_rank = v_rank, seo_title = v_seo_t, seo_description = v_seo_d
       where a.id = p_id
      returning a.version into v_ver;
      v_id := p_id;
    end if;
    perform private.content_audit(case when p_id is null then 'content_created' else 'content_updated' end, 'articles', v_id,
      jsonb_build_object('after', jsonb_build_object('title', v_title, 'slug', v_slug)));

  -- ===================== PAGE =====================
  elsif v_kind = 'page' then
    if p_id is not null then
      select * into v_p from public.content_pages c where c.id = p_id and c.deleted_at is null for update;
      if not found then
        raise exception 'NOT_FOUND: page not found' using errcode = 'P0002';
      end if;
      if p_expected_version is not null and p_expected_version <> v_p.version then
        raise exception 'CONFLICT_VERSION: this page was changed by someone else, please reload' using errcode = '40001';
      end if;
    end if;
    v_slug  := lower(private.content_pick(v_data, 'slug', v_p.slug, 120, 'The address (slug)'));
    v_pkind := lower(coalesce(private.content_pick(v_data, 'kind', v_p.kind, 20, 'The page kind'), 'info'));
    v_title := private.content_pick(v_data, 'title', v_p.title, 200, 'The title');
    v_body  := coalesce(private.content_pick(v_data, 'body_md', v_p.body_md, 100000, 'The body', false), '');
    v_seo_t := private.content_pick(v_data, 'seo_title', v_p.seo_title, 160, 'The SEO title');
    v_seo_d := private.content_pick(v_data, 'seo_description', v_p.seo_description, 320, 'The SEO description');
    if v_slug is null or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
      raise exception 'VALIDATION_FAILED: the address (slug) can only have lowercase letters, numbers and single dashes' using errcode = '22023';
    end if;
    if v_pkind not in ('policy', 'info') then
      raise exception 'VALIDATION_FAILED: page kind must be policy or info' using errcode = '22023';
    end if;
    if v_title is null then
      raise exception 'VALIDATION_FAILED: write a title' using errcode = '22023';
    end if;
    if p_id is null then
      insert into public.content_pages (slug, kind, title, body_md, seo_title, seo_description)
      values (v_slug, v_pkind, v_title, v_body, v_seo_t, v_seo_d)
      returning id, version into v_id, v_ver;
    else
      update public.content_pages c
         set slug = v_slug, kind = v_pkind, title = v_title, body_md = v_body, seo_title = v_seo_t, seo_description = v_seo_d
       where c.id = p_id
      returning c.version into v_ver;
      v_id := p_id;
    end if;
    perform private.content_audit(case when p_id is null then 'content_created' else 'content_updated' end, 'content_pages', v_id,
      jsonb_build_object('after', jsonb_build_object('title', v_title, 'slug', v_slug)));

  -- ===================== HOMEPAGE SECTION =====================
  elsif v_kind = 'section' then
    if p_id is not null then
      select * into v_s from public.homepage_sections s where s.id = p_id for update;
      if not found then
        raise exception 'NOT_FOUND: section not found' using errcode = 'P0002';
      end if;
      if p_expected_version is not null
         and p_expected_version <> (extract(epoch from v_s.updated_at) * 1000000)::bigint then
        raise exception 'CONFLICT_VERSION: this section was changed by someone else, please reload' using errcode = '40001';
      end if;
    end if;
    v_type := lower(private.content_pick(v_data, 'type', v_s.type, 40, 'The section type'));
    if v_type is null or v_type not in ('hero', 'exploring', 'featured_collection', 'banner', 'new_arrivals') then
      raise exception 'VALIDATION_FAILED: section type must be hero, exploring, featured_collection, banner or new_arrivals' using errcode = '22023';
    end if;
    v_config := case when v_data ? 'config' then v_data -> 'config' else coalesce(v_s.config, '{}'::jsonb) end;
    v_problem := private.content_config_problem(v_config);
    if v_problem is not null then
      raise exception 'VALIDATION_FAILED: %', v_problem using errcode = '22023';
    end if;
    v_sort := case when v_data ? 'sort_order' then nullif(btrim(v_data ->> 'sort_order'), '')::integer
                   when p_id is not null then v_s.sort_order
                   else (select coalesce(max(x.sort_order), 0) + 10 from public.homepage_sections x) end;
    if p_id is null then
      insert into public.homepage_sections (type, config, sort_order)
      values (v_type, v_config, coalesce(v_sort, 0))
      returning id, updated_at into v_id, v_upd;
    else
      update public.homepage_sections s
         set type = v_type, config = v_config, sort_order = coalesce(v_sort, 0)
       where s.id = p_id
      returning s.updated_at into v_upd;
      v_id := p_id;
    end if;
    v_ver := (extract(epoch from v_upd) * 1000000)::bigint;
    perform private.content_audit(case when p_id is null then 'content_created' else 'content_updated' end, 'homepage_sections', v_id,
      jsonb_build_object('after', jsonb_build_object('type', v_type)));

  -- ===================== BANNER =====================
  elsif v_kind = 'banner' then
    if p_id is not null then
      select * into v_b from public.banners b where b.id = p_id for update;
      if not found then
        raise exception 'NOT_FOUND: banner not found' using errcode = 'P0002';
      end if;
      if p_expected_version is not null
         and p_expected_version <> (extract(epoch from v_b.updated_at) * 1000000)::bigint then
        raise exception 'CONFLICT_VERSION: this banner was changed by someone else, please reload' using errcode = '40001';
      end if;
    end if;
    v_place := lower(private.content_pick(v_data, 'placement', v_b.placement, 40, 'The placement'));
    v_title := private.content_pick(v_data, 'title', v_b.title, 120, 'The title');
    v_img   := private.content_pick(v_data, 'image_path', v_b.image_path, 500, 'The image', false);
    v_alt   := private.content_pick(v_data, 'alt_text', v_b.alt_text, 200, 'The image description');
    v_link  := private.content_pick(v_data, 'link_url', v_b.link_url, 500, 'The link', false);
    v_end   := case when v_data ? 'unpublish_at' then nullif(btrim(v_data ->> 'unpublish_at'), '')::timestamptz
                    else v_b.unpublish_at end;
    if v_place is null or v_place !~ '^[a-z][a-z0-9_]{1,39}$' then
      raise exception 'VALIDATION_FAILED: choose where the banner is shown (letters, numbers and underscores)' using errcode = '22023';
    end if;
    if not private.content_image_ok(v_img) then
      raise exception 'VALIDATION_FAILED: the image must be an https address or a storage path' using errcode = '22023';
    end if;
    if v_img is not null and v_alt is null then
      raise exception 'VALIDATION_FAILED: describe the image (alt text)' using errcode = '22023';
    end if;
    if not private.content_link_ok(v_link) then
      raise exception 'VALIDATION_FAILED: the link must be a site path starting with / or an https address' using errcode = '22023';
    end if;
    v_sort := case when v_data ? 'sort_order' then nullif(btrim(v_data ->> 'sort_order'), '')::integer
                   when p_id is not null then v_b.sort_order
                   else (select coalesce(max(x.sort_order), 0) + 10 from public.banners x where x.placement = v_place) end;
    if p_id is null then
      insert into public.banners (placement, title, image_path, alt_text, link_url, unpublish_at, sort_order)
      values (v_place, v_title, v_img, v_alt, v_link, v_end, coalesce(v_sort, 0))
      returning id, updated_at into v_id, v_upd;
    else
      update public.banners b
         set placement = v_place, title = v_title, image_path = v_img, alt_text = v_alt, link_url = v_link,
             unpublish_at = v_end, sort_order = coalesce(v_sort, 0)
       where b.id = p_id
      returning b.updated_at into v_upd;
      v_id := p_id;
    end if;
    v_ver := (extract(epoch from v_upd) * 1000000)::bigint;
    perform private.content_audit(case when p_id is null then 'content_created' else 'content_updated' end, 'banners', v_id,
      jsonb_build_object('after', jsonb_build_object('placement', v_place, 'title', v_title)));

  -- ===================== ANNOUNCEMENT BAR =====================
  elsif v_kind = 'announcement' then
    if p_id is not null then
      select * into v_n from public.announcement_bars n where n.id = p_id for update;
      if not found then
        raise exception 'NOT_FOUND: announcement bar not found' using errcode = 'P0002';
      end if;
      if p_expected_version is not null
         and p_expected_version <> (extract(epoch from v_n.updated_at) * 1000000)::bigint then
        raise exception 'CONFLICT_VERSION: this announcement was changed by someone else, please reload' using errcode = '40001';
      end if;
    end if;
    v_msg  := private.content_pick(v_data, 'message', v_n.message, 300, 'The message');
    v_link := private.content_pick(v_data, 'link_url', v_n.link_url, 500, 'The link', false);
    if v_msg is null then
      raise exception 'VALIDATION_FAILED: write the message' using errcode = '22023';
    end if;
    if not private.content_link_ok(v_link) then
      raise exception 'VALIDATION_FAILED: the link must be a site path starting with / or an https address' using errcode = '22023';
    end if;
    v_active := case when v_data ? 'is_active' then (v_data ->> 'is_active')::boolean else coalesce(v_n.is_active, true) end;
    v_start  := case when v_data ? 'starts_at' then nullif(btrim(v_data ->> 'starts_at'), '')::timestamptz else v_n.starts_at end;
    v_end    := case when v_data ? 'ends_at' then nullif(btrim(v_data ->> 'ends_at'), '')::timestamptz else v_n.ends_at end;
    if v_start is not null and v_end is not null and v_end <= v_start then
      raise exception 'VALIDATION_FAILED: the end time must be after the start time' using errcode = '22023';
    end if;
    v_sort := case when v_data ? 'sort_order' then nullif(btrim(v_data ->> 'sort_order'), '')::integer
                   when p_id is not null then v_n.sort_order
                   else (select coalesce(max(x.sort_order), 0) + 10 from public.announcement_bars x) end;
    if p_id is null then
      insert into public.announcement_bars (message, link_url, is_active, starts_at, ends_at, sort_order)
      values (v_msg, v_link, coalesce(v_active, true), v_start, v_end, coalesce(v_sort, 0))
      returning id, updated_at into v_id, v_upd;
    else
      update public.announcement_bars n
         set message = v_msg, link_url = v_link, is_active = coalesce(v_active, true), starts_at = v_start,
             ends_at = v_end, sort_order = coalesce(v_sort, 0)
       where n.id = p_id
      returning n.updated_at into v_upd;
      v_id := p_id;
    end if;
    v_ver := (extract(epoch from v_upd) * 1000000)::bigint;
    perform private.content_audit(case when p_id is null then 'content_created' else 'content_updated' end, 'announcement_bars', v_id,
      jsonb_build_object('after', jsonb_build_object('message', v_msg, 'is_active', coalesce(v_active, true))));

  else
    raise exception 'VALIDATION_FAILED: choose article, page, section, banner or announcement' using errcode = '22023';
  end if;

  return jsonb_build_object('id', v_id, 'kind', v_kind, 'created', p_id is null, 'version', v_ver);
exception
  when unique_violation then
    raise exception 'VALIDATION_FAILED: that address (slug) is already used by another item' using errcode = '22023';
  when check_violation then
    raise exception 'VALIDATION_FAILED: a value is not allowed (check the dates, links and image description)' using errcode = '22023';
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'VALIDATION_FAILED: a number, date or yes/no value is not valid' using errcode = '22023';
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.admin_content_set_state(
  p_kind             text,
  p_id               uuid,
  p_to               text,
  p_publish_at       timestamptz default null,
  p_expected_version bigint      default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind   text := lower(btrim(coalesce(p_kind, '')));
  v_to     text := lower(btrim(coalesce(p_to, '')));
  v_status text;
  v_cur_ver bigint;
  v_old_pub timestamptz;
  v_pub    timestamptz;
  v_new_ver bigint;
  v_upd    timestamptz;
  v_body   text;
  v_type   text;
  v_img    text;
  v_unpub  timestamptz;
  v_table  text;
begin
  if not public.has_permission('content.manage') then
    raise exception 'FORBIDDEN: you cannot manage content' using errcode = '42501';
  end if;
  if v_kind not in ('article', 'page', 'section', 'banner') then
    raise exception 'VALIDATION_FAILED: choose article, page, section or banner (announcement bars use set_active)' using errcode = '22023';
  end if;
  if v_to not in ('draft', 'published', 'archived') then
    raise exception 'VALIDATION_FAILED: choose draft, published or archived' using errcode = '22023';
  end if;
  if p_publish_at is not null and v_kind <> 'article' then
    raise exception 'VALIDATION_FAILED: only articles can be scheduled' using errcode = '22023';
  end if;
  if p_publish_at is not null and v_to <> 'published' then
    raise exception 'VALIDATION_FAILED: a publish time only goes with publishing' using errcode = '22023';
  end if;

  if v_kind = 'article' then
    v_table := 'articles';
    select a.status, a.version, a.publish_at, a.body_md into v_status, v_cur_ver, v_old_pub, v_body
      from public.articles a where a.id = p_id and a.deleted_at is null for update;
  elsif v_kind = 'page' then
    v_table := 'content_pages';
    select c.status, c.version, c.publish_at, c.body_md into v_status, v_cur_ver, v_old_pub, v_body
      from public.content_pages c where c.id = p_id and c.deleted_at is null for update;
  elsif v_kind = 'section' then
    v_table := 'homepage_sections';
    select s.status, (extract(epoch from s.updated_at) * 1000000)::bigint, s.publish_at, s.type
      into v_status, v_cur_ver, v_old_pub, v_type
      from public.homepage_sections s where s.id = p_id for update;
  else
    v_table := 'banners';
    select b.status, (extract(epoch from b.updated_at) * 1000000)::bigint, b.publish_at, b.image_path, b.unpublish_at
      into v_status, v_cur_ver, v_old_pub, v_img, v_unpub
      from public.banners b where b.id = p_id for update;
  end if;
  if not found then
    raise exception 'NOT_FOUND: item not found' using errcode = 'P0002';
  end if;
  if p_expected_version is not null and p_expected_version <> v_cur_ver then
    raise exception 'CONFLICT_VERSION: this item was changed by someone else, please reload' using errcode = '40001';
  end if;

  if v_status = v_to and not (v_to = 'published' and v_kind = 'article' and p_publish_at is not null) then
    return jsonb_build_object('id', p_id, 'kind', v_kind, 'from_status', v_status, 'status', v_to, 'changed', false,
                              'scheduled', (v_to = 'published' and v_old_pub is not null and v_old_pub > now()),
                              'version', v_cur_ver);
  end if;
  if v_status <> v_to and not (   (v_status = 'draft'     and v_to in ('published', 'archived'))
                               or (v_status = 'published' and v_to in ('draft', 'archived'))
                               or (v_status = 'archived'  and v_to in ('draft', 'published'))) then
    raise exception 'VALIDATION_FAILED: a % item cannot be moved to %', v_status, v_to using errcode = '22023';
  end if;

  if v_to = 'published' then
    if v_kind in ('article', 'page') and btrim(coalesce(v_body, '')) = '' then
      raise exception 'VALIDATION_FAILED: write the body before publishing' using errcode = '22023';
    end if;
    if v_kind = 'section' and v_type not in ('hero', 'exploring', 'featured_collection', 'banner', 'new_arrivals') then
      raise exception 'VALIDATION_FAILED: this section type cannot be published' using errcode = '22023';
    end if;
    if v_kind = 'banner' then
      if v_img is null then
        raise exception 'VALIDATION_FAILED: add an image before publishing the banner' using errcode = '22023';
      end if;
      if v_unpub is not null and v_unpub <= now() then
        raise exception 'VALIDATION_FAILED: the banner end time has passed; change it first' using errcode = '22023';
      end if;
    end if;
    if p_publish_at is not null and p_publish_at > now() then
      v_pub := p_publish_at;
    elsif p_publish_at is null and v_old_pub is not null and v_old_pub <= now() then
      v_pub := v_old_pub;
    else
      v_pub := now();
    end if;
  else
    v_pub := v_old_pub;
  end if;

  if v_kind = 'article' then
    update public.articles a set status = v_to, publish_at = v_pub where a.id = p_id
    returning a.version into v_new_ver;
  elsif v_kind = 'page' then
    update public.content_pages c set status = v_to, publish_at = v_pub where c.id = p_id
    returning c.version into v_new_ver;
  elsif v_kind = 'section' then
    update public.homepage_sections s set status = v_to, publish_at = v_pub where s.id = p_id
    returning s.updated_at into v_upd;
    v_new_ver := (extract(epoch from v_upd) * 1000000)::bigint;
  else
    update public.banners b set status = v_to, publish_at = v_pub where b.id = p_id
    returning b.updated_at into v_upd;
    v_new_ver := (extract(epoch from v_upd) * 1000000)::bigint;
  end if;

  perform private.content_audit('content_state_changed', v_table, p_id,
    jsonb_build_object('before', jsonb_build_object('status', v_status),
                       'after',  jsonb_build_object('status', v_to, 'publish_at', v_pub)));

  return jsonb_build_object('id', p_id, 'kind', v_kind, 'from_status', v_status, 'status', v_to, 'changed', true,
                            'scheduled', (v_to = 'published' and v_pub is not null and v_pub > now()),
                            'version', v_new_ver);
exception
  when check_violation then
    raise exception 'VALIDATION_FAILED: the publish and end times do not fit together' using errcode = '22023';
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.admin_content_set_active(
  p_id               uuid,
  p_active           boolean,
  p_expected_version bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n   record;
  v_new timestamptz;
begin
  if not public.has_permission('content.manage') then
    raise exception 'FORBIDDEN: you cannot manage content' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'VALIDATION_FAILED: choose on or off' using errcode = '22023';
  end if;
  select n.id, n.is_active, n.updated_at into v_n from public.announcement_bars n where n.id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: announcement bar not found' using errcode = 'P0002';
  end if;
  if p_expected_version is not null
     and p_expected_version <> (extract(epoch from v_n.updated_at) * 1000000)::bigint then
    raise exception 'CONFLICT_VERSION: this announcement was changed by someone else, please reload' using errcode = '40001';
  end if;
  if v_n.is_active = p_active then
    return jsonb_build_object('id', p_id, 'is_active', p_active, 'changed', false,
                              'version', (extract(epoch from v_n.updated_at) * 1000000)::bigint);
  end if;
  update public.announcement_bars n set is_active = p_active where n.id = p_id returning n.updated_at into v_new;
  perform private.content_audit('content_state_changed', 'announcement_bars', p_id,
    jsonb_build_object('before', jsonb_build_object('is_active', v_n.is_active),
                       'after',  jsonb_build_object('is_active', p_active)));
  return jsonb_build_object('id', p_id, 'is_active', p_active, 'changed', true,
                            'version', (extract(epoch from v_new) * 1000000)::bigint);
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.admin_content_reorder(p_kind text, p_ids uuid[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind  text := lower(btrim(coalesce(p_kind, '')));
  v_count integer;
  v_done  integer;
  v_table text;
begin
  if not public.has_permission('content.manage') then
    raise exception 'FORBIDDEN: you cannot manage content' using errcode = '42501';
  end if;
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 200 then
    raise exception 'VALIDATION_FAILED: send between 1 and 200 items to order' using errcode = '22023';
  end if;
  v_count := array_length(p_ids, 1);
  if (select count(distinct x) from unnest(p_ids) x) <> v_count or array_position(p_ids, null) is not null then
    raise exception 'VALIDATION_FAILED: the list has a repeated or empty item' using errcode = '22023';
  end if;

  if v_kind = 'section' then
    v_table := 'homepage_sections';
    update public.homepage_sections s set sort_order = o.ord::integer * 10
      from unnest(p_ids) with ordinality as o(id, ord) where s.id = o.id;
  elsif v_kind = 'banner' then
    v_table := 'banners';
    update public.banners b set sort_order = o.ord::integer * 10
      from unnest(p_ids) with ordinality as o(id, ord) where b.id = o.id;
  elsif v_kind = 'announcement' then
    v_table := 'announcement_bars';
    update public.announcement_bars n set sort_order = o.ord::integer * 10
      from unnest(p_ids) with ordinality as o(id, ord) where n.id = o.id;
  else
    raise exception 'VALIDATION_FAILED: only sections, banners and announcement bars can be ordered' using errcode = '22023';
  end if;
  get diagnostics v_done = row_count;
  if v_done <> v_count then
    raise exception 'NOT_FOUND: one of the items does not exist' using errcode = 'P0002';
  end if;

  perform private.content_audit('content_reordered', v_table, p_ids[1],
    jsonb_build_object('after', jsonb_build_object('order', to_jsonb(p_ids))));
  return jsonb_build_object('kind', v_kind, 'count', v_count);
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.admin_content_delete(
  p_kind             text,
  p_id               uuid,
  p_expected_version bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind    text := lower(btrim(coalesce(p_kind, '')));
  v_status  text;
  v_slug    text;
  v_label   text;
  v_cur_ver bigint;
  v_table   text;
begin
  if not public.has_permission('content.manage') then
    raise exception 'FORBIDDEN: you cannot manage content' using errcode = '42501';
  end if;

  if v_kind = 'article' then
    v_table := 'articles';
    select a.status, a.slug, a.title, a.version into v_status, v_slug, v_label, v_cur_ver
      from public.articles a where a.id = p_id and a.deleted_at is null for update;
  elsif v_kind = 'page' then
    v_table := 'content_pages';
    select c.status, c.slug, c.title, c.version into v_status, v_slug, v_label, v_cur_ver
      from public.content_pages c where c.id = p_id and c.deleted_at is null for update;
  elsif v_kind = 'section' then
    v_table := 'homepage_sections';
    select s.status, null, s.type, (extract(epoch from s.updated_at) * 1000000)::bigint into v_status, v_slug, v_label, v_cur_ver
      from public.homepage_sections s where s.id = p_id for update;
  elsif v_kind = 'banner' then
    v_table := 'banners';
    select b.status, null, coalesce(b.title, 'Banner'), (extract(epoch from b.updated_at) * 1000000)::bigint
      into v_status, v_slug, v_label, v_cur_ver
      from public.banners b where b.id = p_id for update;
  elsif v_kind = 'announcement' then
    v_table := 'announcement_bars';
    select case when n.is_active then 'active' else 'inactive' end, null, left(n.message, 80),
           (extract(epoch from n.updated_at) * 1000000)::bigint
      into v_status, v_slug, v_label, v_cur_ver
      from public.announcement_bars n where n.id = p_id for update;
  else
    raise exception 'VALIDATION_FAILED: choose article, page, section, banner or announcement' using errcode = '22023';
  end if;
  if not found then
    raise exception 'NOT_FOUND: item not found' using errcode = 'P0002';
  end if;
  if p_expected_version is not null and p_expected_version <> v_cur_ver then
    raise exception 'CONFLICT_VERSION: this item was changed by someone else, please reload' using errcode = '40001';
  end if;

  if v_status in ('published', 'active') then
    raise exception 'VALIDATION_FAILED: unpublish or switch it off before deleting (or archive it instead)' using errcode = '22023';
  end if;
  if v_kind = 'article' and exists (select 1 from public.navigation_items i where i.link_url = '/articles/' || v_slug) then
    raise exception 'VALIDATION_FAILED: this article is linked from a menu; remove the menu link first' using errcode = '22023';
  end if;
  if v_kind = 'page' and exists (select 1 from public.navigation_items i where i.link_url = '/pages/' || v_slug) then
    raise exception 'VALIDATION_FAILED: this page is linked from a menu; remove the menu link first' using errcode = '22023';
  end if;

  if v_kind = 'article' then
    update public.articles a set deleted_at = now() where a.id = p_id;
  elsif v_kind = 'page' then
    update public.content_pages c set deleted_at = now() where c.id = p_id;
  elsif v_kind = 'section' then
    delete from public.homepage_sections s where s.id = p_id;
  elsif v_kind = 'banner' then
    delete from public.banners b where b.id = p_id;
  else
    delete from public.announcement_bars n where n.id = p_id;
  end if;

  perform private.content_audit('content_deleted', v_table, p_id,
    jsonb_build_object('before', jsonb_build_object('status', v_status, 'label', v_label, 'slug', v_slug)));
  return jsonb_build_object('id', p_id, 'kind', v_kind, 'deleted', true);
end;
$$;

-- ---------------------------------------------------------------------------
revoke all on function public.admin_content_list(text, jsonb) from public, anon;
revoke all on function public.admin_content_get(text, uuid) from public, anon;
revoke all on function public.admin_content_save(text, uuid, jsonb, bigint) from public, anon;
revoke all on function public.admin_content_set_state(text, uuid, text, timestamptz, bigint) from public, anon;
revoke all on function public.admin_content_set_active(uuid, boolean, bigint) from public, anon;
revoke all on function public.admin_content_reorder(text, uuid[]) from public, anon;
revoke all on function public.admin_content_delete(text, uuid, bigint) from public, anon;
grant execute on function public.admin_content_list(text, jsonb) to authenticated;
grant execute on function public.admin_content_get(text, uuid) to authenticated;
grant execute on function public.admin_content_save(text, uuid, jsonb, bigint) to authenticated;
grant execute on function public.admin_content_set_state(text, uuid, text, timestamptz, bigint) to authenticated;
grant execute on function public.admin_content_set_active(uuid, boolean, bigint) to authenticated;
grant execute on function public.admin_content_reorder(text, uuid[]) to authenticated;
grant execute on function public.admin_content_delete(text, uuid, bigint) to authenticated;

-- END OF FILE
