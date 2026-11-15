-- Smart Fashion | Phase 1 | 010 content
-- Articles, homepage sections, banners, announcement bars, navigation, content pages (PART 3.5 "Content").
-- Bodies are Markdown (D14); the browser renders them through the sanitizer. No raw HTML is stored for publishing.
-- Scheduled publishing is evaluated at read time (D22): publish_at <= now().
-- Every link_url must be a same-site path or https (blocks javascript: and data: links).

create table if not exists public.articles (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title            text not null check (length(btrim(title)) between 1 and 200),
  excerpt          text,
  body_md          text not null default '',
  cover_image_path text,
  cover_alt        text,
  status           text not null default 'draft' check (status in ('draft','published','archived')),
  publish_at       timestamptz,
  label            text check (label is null or label in ('NEW','TRENDING','EDITORS_PICK')),
  featured_rank    integer check (featured_rank is null or featured_rank >= 0),
  author_id        uuid references auth.users(id) on delete set null,
  seo_title        text check (seo_title is null or length(seo_title) <= 160),
  seo_description  text check (seo_description is null or length(seo_description) <= 320),
  version          integer not null default 1 check (version >= 1),
  deleted_at       timestamptz,
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (cover_image_path is null or length(btrim(coalesce(cover_alt,''))) > 0)   -- alt text required with an image
);
create index if not exists articles_status_idx on public.articles (status, publish_at desc) where deleted_at is null;
create index if not exists articles_featured_idx on public.articles (featured_rank) where featured_rank is not null;

-- config is validated against a per-type schema by admin/server code; here we only guarantee it is a JSON object.
create table if not exists public.homepage_sections (
  id         uuid primary key default gen_random_uuid(),
  type       text not null check (type ~ '^[a-z][a-z0-9_]{1,39}$'),
  config     jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  sort_order integer not null default 0,
  status     text not null default 'draft' check (status in ('draft','published','archived')),
  publish_at timestamptz,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists homepage_sections_order_idx on public.homepage_sections (status, sort_order);

create table if not exists public.banners (
  id            uuid primary key default gen_random_uuid(),
  placement     text not null check (placement ~ '^[a-z][a-z0-9_]{1,39}$'),
  title         text,
  image_path    text,
  alt_text      text,
  link_url      text check (link_url is null or link_url ~ '^(/[^/]|/$|https://)'),
  status        text not null default 'draft' check (status in ('draft','published','archived')),
  publish_at    timestamptz,
  unpublish_at  timestamptz,
  sort_order    integer not null default 0,
  is_demo       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (unpublish_at is null or publish_at is null or unpublish_at > publish_at),
  check (image_path is null or length(btrim(coalesce(alt_text,''))) > 0)
);
create index if not exists banners_placement_idx on public.banners (placement, status, sort_order);

create table if not exists public.announcement_bars (
  id         uuid primary key default gen_random_uuid(),
  message    text not null check (length(btrim(message)) between 1 and 300),
  link_url   text check (link_url is null or link_url ~ '^(/[^/]|/$|https://)'),
  is_active  boolean not null default true,
  starts_at  timestamptz,
  ends_at    timestamptz,
  sort_order integer not null default 0,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table if not exists public.navigation_menus (
  id         uuid primary key default gen_random_uuid(),
  key        text not null unique check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name       text not null,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.navigation_items (
  id          uuid primary key default gen_random_uuid(),
  menu_id     uuid not null references public.navigation_menus(id) on delete cascade,
  parent_id   uuid references public.navigation_items(id) on delete cascade,
  label       text not null check (length(btrim(label)) between 1 and 80),
  link_url    text not null check (link_url ~ '^(/[^/]|/$|https://)'),
  open_in_new boolean not null default false,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);
create index if not exists navigation_items_menu_idx on public.navigation_items (menu_id, sort_order);
create index if not exists navigation_items_parent_idx on public.navigation_items (parent_id);

-- Content pages: policies (privacy, terms, shipping, returns...) and info pages (about, contact...). D29.
create table if not exists public.content_pages (
  id              uuid primary key default gen_random_uuid(),
  slug            text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  kind            text not null default 'info' check (kind in ('policy','info')),
  title           text not null check (length(btrim(title)) between 1 and 200),
  body_md         text not null default '',
  status          text not null default 'draft' check (status in ('draft','published','archived')),
  publish_at      timestamptz,
  seo_title       text check (seo_title is null or length(seo_title) <= 160),
  seo_description text check (seo_description is null or length(seo_description) <= 320),
  version         integer not null default 1 check (version >= 1),
  deleted_at      timestamptz,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists content_pages_status_idx on public.content_pages (status) where deleted_at is null;

select private.attach_touch_trigger('public.articles', true);
select private.attach_touch_trigger('public.homepage_sections');
select private.attach_touch_trigger('public.banners');
select private.attach_touch_trigger('public.announcement_bars');
select private.attach_touch_trigger('public.navigation_menus');
select private.attach_touch_trigger('public.navigation_items');
select private.attach_touch_trigger('public.content_pages', true);

-- END OF FILE
