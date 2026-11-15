-- Smart Fashion | Phase 1 | 006 orders and payments
-- Three SEPARATE state machines (PART 3.3): orders.order_status, orders.payment_status, return_requests.status.
-- order_status is changed ONLY by transition_order() (step 3); payment_status "paid" only by verified server code.
-- Orders are never deleted (history): children use ON DELETE RESTRICT where the history matters.

create table if not exists public.orders (
  id                      uuid primary key default gen_random_uuid(),
  order_number            text not null unique check (order_number ~ '^[A-Z0-9-]{3,32}$'),  -- value supplied by create_order_tx (step 3)
  user_id                 uuid references public.profiles(id) on delete set null,           -- null for guests / after account deletion
  customer_name           text not null check (length(btrim(customer_name)) > 0),
  contact_email           text not null check (position('@' in contact_email) > 1),
  contact_phone           text not null check (contact_phone ~ '^\+?[0-9 ()-]{7,20}$'),
  idempotency_key         uuid not null unique,                                              -- one order per key (PART 3.4 step 4)
  order_status            text not null default 'pending_payment'
                          check (order_status in ('pending_payment','awaiting_confirmation','confirmed','processing',
                                                  'packed','shipped','delivered','cancelled','expired')),
  payment_status          text not null default 'unpaid'
                          check (payment_status in ('unpaid','pending','paid','failed','partially_refunded','refunded')),
  payment_method          text not null check (payment_method in ('online','cod')),
  requires_attention      boolean not null default false,
  attention_reason        text,
  first_viewed_at         timestamptz,                                                       -- null = "new order" in admin
  guest_access_token_hash text,                                                              -- hash only; never the token itself
  invoice_number          text unique,                                                       -- sequential, assigned by a function (step 3)
  invoice_issued_at       timestamptz,
  currency                text not null default 'INR' check (currency = 'INR'),
  subtotal_minor          bigint not null check (subtotal_minor >= 0),
  discount_total_minor    bigint not null default 0 check (discount_total_minor >= 0),
  shipping_charge_minor   bigint not null default 0 check (shipping_charge_minor >= 0),
  cod_charge_minor        bigint not null default 0 check (cod_charge_minor >= 0),
  tax_total_minor         bigint not null default 0 check (tax_total_minor >= 0),            -- already INSIDE the prices (tax-inclusive, D07)
  total_minor             bigint not null check (total_minor >= 0),
  coupon_code             text,
  shipping_method         text,
  tax_breakup             jsonb not null default '[]'::jsonb check (jsonb_typeof(tax_breakup) = 'array'),
  shipping_address        jsonb not null check (jsonb_typeof(shipping_address) = 'object'),  -- snapshot
  billing_address         jsonb check (billing_address is null or jsonb_typeof(billing_address) = 'object'),
  place_of_supply         text,
  courier_name            text,
  tracking_number         text,
  tracking_url            text check (tracking_url is null or tracking_url ~ '^https://'),
  placed_at               timestamptz not null default now(),
  confirmed_at            timestamptz,
  packed_at               timestamptz,
  shipped_at              timestamptz,
  delivered_at            timestamptz,
  cancelled_at            timestamptz,
  cancellation_reason     text,
  internal_note           text,
  is_demo                 boolean not null default false,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  -- The invariant behind "lines always sum to the total":
  check (total_minor = subtotal_minor - discount_total_minor + shipping_charge_minor + cod_charge_minor),
  check (discount_total_minor <= subtotal_minor),
  check (payment_method = 'cod' or cod_charge_minor = 0)
);
create index if not exists orders_user_idx on public.orders (user_id, placed_at desc);
create index if not exists orders_status_idx on public.orders (order_status, placed_at desc);
create index if not exists orders_payment_status_idx on public.orders (payment_status);
create index if not exists orders_placed_idx on public.orders (placed_at desc);
create index if not exists orders_email_idx on public.orders (lower(contact_email));
create index if not exists orders_attention_idx on public.orders (placed_at desc) where requires_attention;
create index if not exists orders_unviewed_idx on public.orders (placed_at desc) where first_viewed_at is null;

-- Snapshot of what was bought: later product edits never change old orders (PART 6 section 5).
create table if not exists public.order_items (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references public.orders(id) on delete cascade,
  product_id          uuid references public.products(id) on delete set null,
  variant_id          uuid references public.product_variants(id) on delete set null,
  product_name        text not null,
  sku                 text not null,
  color               text not null,
  size                text not null,
  image_path          text,
  unit_price_minor    bigint not null check (unit_price_minor >= 0),
  compare_at_minor    bigint check (compare_at_minor is null or compare_at_minor >= 0),
  quantity            integer not null check (quantity > 0),
  line_subtotal_minor bigint not null check (line_subtotal_minor >= 0),
  line_discount_minor bigint not null default 0 check (line_discount_minor >= 0),
  tax_minor           bigint not null default 0 check (tax_minor >= 0),
  tax_class_code      text,
  hsn_code            text,
  tax_rate_bp         integer check (tax_rate_bp is null or tax_rate_bp between 0 and 10000),
  is_demo             boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (line_subtotal_minor = unit_price_minor * quantity),
  check (line_discount_minor <= line_subtotal_minor)
);
create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists order_items_product_idx on public.order_items (product_id);
create index if not exists order_items_variant_idx on public.order_items (variant_id);

-- Order history. APPEND-ONLY. visibility 'customer' events may be shown on the customer's order page.
create table if not exists public.order_events (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete restrict,
  event_type  text not null,
  from_status text,
  to_status   text,
  reason      text,
  actor_id    uuid,
  actor_type  text not null default 'system' check (actor_type in ('customer','staff','system','webhook')),
  visibility  text not null default 'staff' check (visibility in ('customer','staff')),
  metadata    jsonb not null default '{}'::jsonb,
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events (order_id, created_at);

-- Allowed-transition table read by transition_order() (step 3). Reference data from PART 3.3.
--   requires_reason  : the caller must give a reason
--   customer_allowed : the customer may do it themselves (instant cancel before packing, D17)
--   is_request       : the change is only a REQUEST that staff review (cancel after packing)
create table if not exists public.order_status_transitions (
  from_status      text not null,
  to_status        text not null,
  requires_reason  boolean not null default false,
  customer_allowed boolean not null default false,
  is_request       boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (from_status, to_status),
  check (from_status in ('pending_payment','awaiting_confirmation','confirmed','processing','packed','shipped','delivered','cancelled','expired')),
  check (to_status   in ('pending_payment','awaiting_confirmation','confirmed','processing','packed','shipped','delivered','cancelled','expired'))
);
insert into public.order_status_transitions (from_status, to_status, requires_reason, customer_allowed, is_request) values
  ('pending_payment',       'confirmed',  false, false, false),
  ('pending_payment',       'cancelled',  true,  true,  false),
  ('pending_payment',       'expired',    false, false, false),
  ('awaiting_confirmation', 'confirmed',  false, false, false),
  ('awaiting_confirmation', 'cancelled',  true,  true,  false),
  ('confirmed',             'processing', false, false, false),
  ('confirmed',             'cancelled',  true,  true,  false),
  ('processing',            'packed',     false, false, false),
  ('processing',            'cancelled',  true,  true,  false),
  ('packed',                'shipped',    false, false, false),
  ('packed',                'cancelled',  true,  false, true),
  ('shipped',               'delivered',  false, false, false)
on conflict (from_status, to_status) do nothing;

create table if not exists public.coupon_redemptions (
  id             uuid primary key default gen_random_uuid(),
  coupon_id      uuid not null references public.coupons(id) on delete restrict,
  order_id       uuid not null references public.orders(id) on delete restrict,
  user_id        uuid references public.profiles(id) on delete set null,
  status         text not null default 'pending' check (status in ('pending','redeemed','released')),
  discount_minor bigint not null check (discount_minor >= 0),
  redeemed_at    timestamptz,
  released_at    timestamptz,
  is_demo        boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (coupon_id, order_id)
);
create index if not exists coupon_redemptions_user_idx on public.coupon_redemptions (user_id);
create index if not exists coupon_redemptions_order_idx on public.coupon_redemptions (order_id);

-- Payment attempts. COD also gets a row (provider 'cod').
create table if not exists public.payments (
  id                   uuid primary key default gen_random_uuid(),
  order_id             uuid not null references public.orders(id) on delete restrict,
  provider             text not null check (provider in ('razorpay','cod')),
  method               text,
  status               text not null default 'created' check (status in ('created','pending','paid','failed')),
  amount_minor         bigint not null check (amount_minor > 0),
  currency             text not null default 'INR' check (currency = 'INR'),
  provider_order_id    text,
  provider_payment_id  text,
  signature_verified_at timestamptz,
  failure_code         text,
  failure_reason       text,
  paid_at              timestamptz,
  reconciled_by        uuid references auth.users(id) on delete set null,   -- COD manual reconciliation (audited)
  reconciled_at        timestamptz,
  idempotency_key      uuid unique,
  is_demo              boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (status <> 'paid' or paid_at is not null),
  -- an online payment can be "paid" only after its signature was verified server-side
  check (status <> 'paid' or provider <> 'razorpay' or signature_verified_at is not null)
);
create unique index if not exists payments_provider_payment_idx
  on public.payments (provider, provider_payment_id) where provider_payment_id is not null;
create index if not exists payments_order_idx on public.payments (order_id);
create index if not exists payments_provider_order_idx on public.payments (provider_order_id);

-- Webhook inbox. UNIQUE (provider, provider_event_id) makes replays do nothing (PART 3.4).
create table if not exists public.payment_events (
  id                bigint generated always as identity primary key,
  provider          text not null default 'razorpay',
  provider_event_id text not null,
  event_type        text not null,
  order_id          uuid references public.orders(id) on delete restrict,
  payment_id        uuid references public.payments(id) on delete restrict,
  payload           jsonb not null,
  signature_valid   boolean not null,
  processing_status text not null default 'received' check (processing_status in ('received','processed','ignored','failed')),
  processing_note   text,
  received_at       timestamptz not null default now(),
  processed_at      timestamptz,
  is_demo           boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (provider, provider_event_id)
);
create index if not exists payment_events_order_idx on public.payment_events (order_id);
create index if not exists payment_events_payment_idx on public.payment_events (payment_id);

select private.attach_touch_trigger('public.orders');
select private.attach_touch_trigger('public.order_items');
select private.attach_touch_trigger('public.order_status_transitions');
select private.attach_touch_trigger('public.coupon_redemptions');
select private.attach_touch_trigger('public.payments');
select private.attach_touch_trigger('public.payment_events');
select private.attach_append_only_trigger('public.order_events');

-- END OF FILE
