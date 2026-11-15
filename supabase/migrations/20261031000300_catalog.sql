-- Smart Fashion | Phase 1 | 003 catalog
-- Tax classes, size guides, categories (max 2 levels), collections, products, colors, images, variants, FAQs.
-- D04: product -> colors -> size variants (SKU rows). Colors are variants of ONE product.
-- D05: money is bigint paise (_minor). D22: publish/sale windows are evaluated at read time.
-- Stock lives in 008_inventory (not here).

-- Tax classes. GST rates are configuration, not code (D07). Rates are in basis points: 500 = 5%.
-- Optional price slab: if price_threshold_minor is set, items priced above it use rate_above_threshold_bp
-- (apparel GST can depend on price; confirm with your accountant). quote_cart (step 3) applies this.
create table if not exists public.tax_classes (
  id                      uuid primary key default gen_random_uuid(),
  code                    text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  name                    text not null,
  hsn_code                text check (hsn_code is null or hsn_code ~ '^[0-9]{4,8}$'),
  rate_bp                 integer not null check (rate_bp between 0 and 10000),
  price_threshold_minor   bigint check (price_threshold_minor is null or price_threshold_minor > 0),
  rate_above_threshold_bp integer check (rate_above_threshold_bp is null or rate_above_threshold_bp between 0 and 10000),
  is_active               boolean not null default true,
  is_demo                 boolean not null default false,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  check ((price_threshold_minor is null) = (rate_above_threshold_bp is null))
);

-- Reusable size guides. chart = {"columns":[...],"rows":[[...],...]} (shape checked by the app/admin).
create table if not exists public.size_guides (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 120),
  description text,
  chart       jsonb not null default '{}'::jsonb check (jsonb_typeof(chart) = 'object'),
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Categories: at most two levels (a child's parent must itself be top-level). Enforced by trigger below.
create table if not exists public.categories (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name          text not null check (length(name) between 1 and 120),
  parent_id     uuid references public.categories(id) on delete restrict,
  description   text,
  image_path    text,
  size_guide_id uuid references public.size_guides(id) on delete set null,
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  deleted_at    timestamptz,
  is_demo       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);
create index if not exists categories_parent_idx on public.categories (parent_id);
create index if not exists categories_size_guide_idx on public.categories (size_guide_id);

create or replace function private.check_category_depth()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.parent_id is not null then
    -- the parent must be top-level
    if exists (select 1 from public.categories p where p.id = new.parent_id and p.parent_id is not null) then
      raise exception 'categories allow at most two levels' using errcode = '23514';
    end if;
    -- a category that already has children cannot become a child itself
    if exists (select 1 from public.categories c where c.parent_id = new.id) then
      raise exception 'categories allow at most two levels' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_categories_depth on public.categories;
create trigger trg_categories_depth before insert or update of parent_id on public.categories
  for each row execute function private.check_category_depth();

-- Collections (D15). Featured/Trending are manual; New Arrivals = auto_new; Sale = auto_sale.
create table if not exists public.collections (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text not null check (length(name) between 1 and 120),
  description text,
  image_path  text,
  type        text not null default 'manual' check (type in ('manual','auto_new','auto_sale')),
  is_active   boolean not null default true,
  publish_at  timestamptz,
  sort_order  integer not null default 0,
  deleted_at  timestamptz,
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Products. Colors/sizes/stock are in child tables. Money in paise.
-- description_md is Markdown (D14); the service layer renders it through the sanitizer.
create table if not exists public.products (
  id                uuid primary key default gen_random_uuid(),
  slug              text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name              text not null check (length(name) between 1 and 200),
  short_description text,
  description_md    text,
  status            text not null default 'draft' check (status in ('draft','published','archived')),
  publish_at        timestamptz,
  base_price_minor  bigint not null check (base_price_minor >= 0),
  sale_price_minor  bigint check (sale_price_minor is null or sale_price_minor >= 0),
  sale_start        timestamptz,
  sale_end          timestamptz,
  tax_class_id      uuid references public.tax_classes(id) on delete restrict,
  fit               text check (fit is null or length(fit) <= 60),
  fabric            text,
  care              text,
  size_guide_id     uuid references public.size_guides(id) on delete set null,
  meta_title        text check (meta_title is null or length(meta_title) <= 160),
  meta_description  text check (meta_description is null or length(meta_description) <= 320),
  rating_avg        numeric(3,2) check (rating_avg is null or (rating_avg >= 0 and rating_avg <= 5)),
  rating_count      integer not null default 0 check (rating_count >= 0),
  version           integer not null default 1 check (version >= 1),
  created_by        uuid references auth.users(id) on delete set null,
  deleted_at        timestamptz,
  is_demo           boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- sale price must be lower than the base price, and a sale needs a complete window
  check (sale_price_minor is null or sale_price_minor < base_price_minor),
  check ((sale_price_minor is null and sale_start is null and sale_end is null)
      or (sale_price_minor is not null and sale_start is not null and sale_end is not null and sale_end > sale_start)),
  -- a published product must have a tax class (quote_cart needs it)
  check (status <> 'published' or tax_class_id is not null)
);
create index if not exists products_status_idx on public.products (status, publish_at) where deleted_at is null;
create index if not exists products_tax_class_idx on public.products (tax_class_id);
create index if not exists products_size_guide_idx on public.products (size_guide_id);
create index if not exists products_sale_idx on public.products (sale_start, sale_end) where sale_price_minor is not null;
-- Search groundwork for D26 (the search function itself comes in step 3).
create index if not exists products_name_fts_idx on public.products
  using gin (to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(short_description,'')));

-- Product <-> category (many to many).
create table if not exists public.product_categories (
  product_id  uuid not null references public.products(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (product_id, category_id)
);
create index if not exists product_categories_category_idx on public.product_categories (category_id);

create table if not exists public.collection_products (
  collection_id uuid not null references public.collections(id) on delete cascade,
  product_id    uuid not null references public.products(id) on delete cascade,
  sort_order    integer not null default 0,
  is_demo       boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (collection_id, product_id)
);
create index if not exists collection_products_product_idx on public.collection_products (product_id);

-- Colors of a product. swatch_hex is data (a customer-visible color sample), not site styling.
create table if not exists public.product_colors (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  slug       text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name       text not null check (length(name) between 1 and 80),
  swatch_hex text check (swatch_hex is null or swatch_hex ~ '^#[0-9a-fA-F]{6}$'),
  sort_order integer not null default 0,
  is_active  boolean not null default true,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, slug),
  unique (id, product_id)   -- lets child tables prove a color belongs to the same product
);

-- Images: three WebP widths (D19). color_id null = shared by all colors. Alt text is required.
create table if not exists public.product_images (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  color_id   uuid,
  path_480   text not null,
  path_960   text not null,
  path_1600  text not null,
  width      integer not null check (width > 0),
  height     integer not null check (height > 0),
  alt_text   text not null check (length(btrim(alt_text)) > 0),
  sort_order integer not null default 0,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (color_id, product_id) references public.product_colors(id, product_id) on delete cascade
);
create index if not exists product_images_product_idx on public.product_images (product_id, sort_order);
create index if not exists product_images_color_idx on public.product_images (color_id);

-- Variants = SKU rows (color + size). price_override_minor, when set, replaces the base price for this variant
-- (quote_cart in step 3 defines how it combines with a sale; logged as P1-06). Soft-deleted when order history exists.
create table if not exists public.product_variants (
  id                   uuid primary key default gen_random_uuid(),
  product_id           uuid not null references public.products(id) on delete cascade,
  color_id             uuid not null,
  sku                  text not null unique check (length(btrim(sku)) > 0),
  size                 text not null check (length(btrim(size)) > 0),
  price_override_minor bigint check (price_override_minor is null or price_override_minor >= 0),
  weight_grams         integer check (weight_grams is null or weight_grams >= 0),
  sort_order           integer not null default 0,
  is_active            boolean not null default true,
  deleted_at           timestamptz,
  is_demo              boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (color_id, product_id) references public.product_colors(id, product_id) on delete cascade
);
create unique index if not exists product_variants_unique_size_idx
  on public.product_variants (product_id, color_id, size) where deleted_at is null;
create index if not exists product_variants_product_idx on public.product_variants (product_id);
create index if not exists product_variants_color_idx on public.product_variants (color_id);

create table if not exists public.related_products (
  product_id         uuid not null references public.products(id) on delete cascade,
  related_product_id uuid not null references public.products(id) on delete cascade,
  sort_order         integer not null default 0,
  is_demo            boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  primary key (product_id, related_product_id),
  check (product_id <> related_product_id)
);
create index if not exists related_products_related_idx on public.related_products (related_product_id);

-- FAQs (D18): scope global, category or product.
create table if not exists public.faqs (
  id           uuid primary key default gen_random_uuid(),
  scope        text not null check (scope in ('global','category','product')),
  category_id  uuid references public.categories(id) on delete cascade,
  product_id   uuid references public.products(id) on delete cascade,
  question     text not null check (length(btrim(question)) > 0),
  answer_md    text not null check (length(btrim(answer_md)) > 0),
  sort_order   integer not null default 0,
  is_published boolean not null default true,
  is_demo      boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (
    (scope = 'global'   and category_id is null     and product_id is null) or
    (scope = 'category' and category_id is not null and product_id is null) or
    (scope = 'product'  and product_id is not null  and category_id is null)
  )
);
create index if not exists faqs_category_idx on public.faqs (category_id);
create index if not exists faqs_product_idx on public.faqs (product_id);

-- Timestamps (products are versioned, D35)
select private.attach_touch_trigger('public.tax_classes');
select private.attach_touch_trigger('public.size_guides');
select private.attach_touch_trigger('public.categories');
select private.attach_touch_trigger('public.collections');
select private.attach_touch_trigger('public.products', true);
select private.attach_touch_trigger('public.product_categories');
select private.attach_touch_trigger('public.collection_products');
select private.attach_touch_trigger('public.product_colors');
select private.attach_touch_trigger('public.product_images');
select private.attach_touch_trigger('public.product_variants');
select private.attach_touch_trigger('public.related_products');
select private.attach_touch_trigger('public.faqs');

-- END OF FILE
