-- Smart Fashion | Phase 1 | 005 commerce configuration
-- Coupons (D09), shipping zones/rates and serviceable PIN codes (D06). Money in paise (_minor).
-- Coupon codes are never listed to customers; validation happens inside quote_cart / validate-coupon (step 3/4).

create table if not exists public.coupons (
  id                         uuid primary key default gen_random_uuid(),
  code                       text not null check (code ~ '^[A-Za-z0-9_-]{3,40}$'),
  description                text,
  discount_type              text not null check (discount_type in ('percent','fixed')),
  -- percent: basis points (1000 = 10%); fixed: paise
  discount_value             bigint not null check (discount_value > 0),
  max_discount_minor         bigint check (max_discount_minor is null or max_discount_minor > 0),
  min_order_minor            bigint not null default 0 check (min_order_minor >= 0),
  excludes_discounted_items  boolean not null default false,   -- D09: skip lines that already have a sale price
  first_order_only           boolean not null default false,
  starts_at                  timestamptz,
  ends_at                    timestamptz,
  usage_limit_total          integer check (usage_limit_total is null or usage_limit_total > 0),
  usage_limit_per_user       integer check (usage_limit_per_user is null or usage_limit_per_user > 0),
  is_active                  boolean not null default true,
  version                    integer not null default 1 check (version >= 1),
  created_by                 uuid references auth.users(id) on delete set null,
  deleted_at                 timestamptz,
  is_demo                    boolean not null default false,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  check (discount_type <> 'percent' or discount_value <= 10000),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
-- Codes are case-insensitive and unique among non-deleted coupons.
create unique index if not exists coupons_code_unique_idx on public.coupons (lower(code)) where deleted_at is null;

-- Shipping zones group Indian states. A state may appear in only one active zone (enforced by the admin service/test).
create table if not exists public.shipping_zones (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(btrim(name)) > 0),
  states     text[] not null default '{}',
  is_default boolean not null default false,
  is_active  boolean not null default true,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- At most one default zone.
create unique index if not exists shipping_zones_one_default_idx on public.shipping_zones (is_default) where is_default;

create table if not exists public.shipping_rates (
  id                 uuid primary key default gen_random_uuid(),
  zone_id            uuid not null references public.shipping_zones(id) on delete cascade,
  method             text not null check (method in ('standard','express')),
  name               text not null,
  charge_minor       bigint not null check (charge_minor >= 0),
  free_above_minor   bigint check (free_above_minor is null or free_above_minor >= 0),
  estimated_min_days integer not null check (estimated_min_days >= 0),
  estimated_max_days integer not null check (estimated_max_days >= estimated_min_days),
  is_active          boolean not null default true,
  is_demo            boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (zone_id, method)
);

create table if not exists public.serviceable_pincodes (
  pincode        text primary key check (pincode ~ '^[1-9][0-9]{5}$'),
  zone_id        uuid not null references public.shipping_zones(id) on delete restrict,
  city           text,
  state          text not null,
  cod_available  boolean not null default true,
  is_active      boolean not null default true,
  is_demo        boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists serviceable_pincodes_zone_idx on public.serviceable_pincodes (zone_id);

select private.attach_touch_trigger('public.coupons', true);
select private.attach_touch_trigger('public.shipping_zones');
select private.attach_touch_trigger('public.shipping_rates');
select private.attach_touch_trigger('public.serviceable_pincodes');

-- END OF FILE
