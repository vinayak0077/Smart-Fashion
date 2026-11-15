-- Smart Fashion | Phase 1 | 008 inventory
-- PART 3.4: available = on_hand - reserved. Changes go through server functions (step 3) that also write
-- inventory_movements, so the ledger always explains the number. There are NO direct-write policies on these tables.

create table if not exists public.inventory (
  variant_id          uuid primary key references public.product_variants(id) on delete cascade,
  on_hand             integer not null default 0 check (on_hand >= 0),
  reserved            integer not null default 0 check (reserved >= 0),
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  is_demo             boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (reserved <= on_hand)       -- available can never go negative
);

-- Append-only stock ledger.
create table if not exists public.inventory_movements (
  id             bigint generated always as identity primary key,
  variant_id     uuid not null references public.product_variants(id) on delete restrict,
  delta          integer not null check (delta <> 0),
  reason         text not null check (reason in ('initial','adjustment','correction','damage','sale','return_restock','reservation_release')),
  reference_type text,
  reference_id   uuid,
  note           text,
  actor_id       uuid,
  is_demo        boolean not null default false,
  created_at     timestamptz not null default now()
);
create index if not exists inventory_movements_variant_idx on public.inventory_movements (variant_id, created_at desc);
create index if not exists inventory_movements_reference_idx on public.inventory_movements (reference_type, reference_id);
-- Restock on return can NEVER be credited twice for the same return item (PART 3.4).
create unique index if not exists inventory_movements_return_restock_once_idx
  on public.inventory_movements (reference_id) where reason = 'return_restock';

create table if not exists public.stock_reservations (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete restrict,
  variant_id  uuid not null references public.product_variants(id) on delete restrict,
  quantity    integer not null check (quantity > 0),
  status      text not null default 'active' check (status in ('active','converted','released','expired')),
  expires_at  timestamptz not null,
  released_at timestamptz,
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (order_id, variant_id)
);
-- Used by the expiry job and the lazy release check.
create index if not exists stock_reservations_expiry_idx on public.stock_reservations (expires_at) where status = 'active';
create index if not exists stock_reservations_variant_idx on public.stock_reservations (variant_id);

select private.attach_touch_trigger('public.inventory');
select private.attach_touch_trigger('public.stock_reservations');
select private.attach_append_only_trigger('public.inventory_movements');

-- END OF FILE
