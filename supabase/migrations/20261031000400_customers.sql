-- Smart Fashion | Phase 1 | 004 customers
-- Profiles (NO role column, D13), addresses, wishlists, carts (signed-in users only, D11), deletion requests (D34).
-- The profile row is created for a new sign-up by a trigger in step 3; until then the app/tests insert it.

create table if not exists public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  full_name        text check (full_name is null or length(full_name) <= 120),
  phone            text check (phone is null or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  avatar_path      text,
  marketing_opt_in boolean not null default false,
  anonymized_at    timestamptz,
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- India only in v1 (D06): country is fixed, PIN is 6 digits and the first digit is 1-9.
create table if not exists public.addresses (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.profiles(id) on delete cascade,
  label               text check (label is null or length(label) <= 40),
  full_name           text not null check (length(btrim(full_name)) > 0),
  phone               text not null check (phone ~ '^\+?[0-9 ()-]{7,20}$'),
  line1               text not null check (length(btrim(line1)) > 0),
  line2               text,
  landmark            text,
  city                text not null check (length(btrim(city)) > 0),
  state               text not null check (length(btrim(state)) > 0),
  pincode             text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  country             text not null default 'India' check (country = 'India'),
  is_default_shipping boolean not null default false,
  is_default_billing  boolean not null default false,
  deleted_at          timestamptz,
  is_demo             boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists addresses_user_idx on public.addresses (user_id) where deleted_at is null;
create unique index if not exists addresses_one_default_shipping_idx
  on public.addresses (user_id) where is_default_shipping and deleted_at is null;
create unique index if not exists addresses_one_default_billing_idx
  on public.addresses (user_id) where is_default_billing and deleted_at is null;

create table if not exists public.wishlists (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null unique references public.profiles(id) on delete cascade,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Wishlist stores product + optional color/variant (D04).
create table if not exists public.wishlist_items (
  id          uuid primary key default gen_random_uuid(),
  wishlist_id uuid not null references public.wishlists(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  color_id    uuid references public.product_colors(id) on delete cascade,
  variant_id  uuid references public.product_variants(id) on delete cascade,
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists wishlist_items_unique_idx on public.wishlist_items
  (wishlist_id, product_id,
   coalesce(color_id,   '00000000-0000-0000-0000-000000000000'::uuid),
   coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists wishlist_items_product_idx on public.wishlist_items (product_id);
create index if not exists wishlist_items_color_idx on public.wishlist_items (color_id);
create index if not exists wishlist_items_variant_idx on public.wishlist_items (variant_id);

create table if not exists public.carts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null unique references public.profiles(id) on delete cascade,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A cart line is ONLY variant + quantity. Prices are never stored here (PART 0.4).
create table if not exists public.cart_items (
  id         uuid primary key default gen_random_uuid(),
  cart_id    uuid not null references public.carts(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  quantity   integer not null check (quantity between 1 and 100),
  is_demo    boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cart_id, variant_id)
);
create index if not exists cart_items_variant_idx on public.cart_items (variant_id);

-- Account deletion (D34). user_id is kept as a plain reference so the request survives the auth user.
create table if not exists public.account_deletion_requests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references auth.users(id) on delete set null,
  status       text not null default 'requested'
               check (status in ('requested','cancelled','processing','completed','blocked')),
  reason       text check (reason is null or length(reason) <= 1000),
  staff_note   text,
  requested_at timestamptz not null default now(),
  scheduled_for timestamptz,
  processed_at timestamptz,
  processed_by uuid references auth.users(id) on delete set null,
  is_demo      boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists account_deletion_requests_user_idx on public.account_deletion_requests (user_id);
create index if not exists account_deletion_requests_status_idx on public.account_deletion_requests (status);
-- A person can have only one open request at a time.
create unique index if not exists account_deletion_requests_one_open_idx
  on public.account_deletion_requests (user_id) where status in ('requested','processing');

select private.attach_touch_trigger('public.profiles');
select private.attach_touch_trigger('public.addresses');
select private.attach_touch_trigger('public.wishlists');
select private.attach_touch_trigger('public.wishlist_items');
select private.attach_touch_trigger('public.carts');
select private.attach_touch_trigger('public.cart_items');
select private.attach_touch_trigger('public.account_deletion_requests');

-- END OF FILE
