-- Smart Fashion | Phase 1 | 007 returns and refunds
-- Return machine (PART 3.3): submitted -> under_review -> approved|rejected;
-- approved -> item_received -> refund_processing -> refunded -> closed; rejected -> closed.
-- Request type: cancellation | return | refund. Status moves are applied by server functions (step 3).
-- Exchanges are deferred (D17).

create table if not exists public.return_requests (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null references public.orders(id) on delete restrict,
  user_id         uuid references public.profiles(id) on delete set null,
  request_type    text not null check (request_type in ('cancellation','return','refund')),
  status          text not null default 'submitted'
                  check (status in ('submitted','under_review','approved','rejected','item_received',
                                    'refund_processing','refunded','closed')),
  reason_code     text,
  reason_text     text check (reason_text is null or length(reason_text) <= 2000),
  evidence_paths  text[] not null default '{}',     -- files in the private return-evidence bucket
  staff_note      text,
  reviewed_by     uuid references auth.users(id) on delete set null,
  reviewed_at     timestamptz,
  closed_at       timestamptz,
  idempotency_key uuid not null unique,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists return_requests_order_idx on public.return_requests (order_id);
create index if not exists return_requests_user_idx on public.return_requests (user_id, created_at desc);
create index if not exists return_requests_status_idx on public.return_requests (status);

create table if not exists public.return_items (
  id                uuid primary key default gen_random_uuid(),
  return_request_id uuid not null references public.return_requests(id) on delete cascade,
  order_item_id     uuid not null references public.order_items(id) on delete restrict,
  quantity          integer not null check (quantity > 0),
  item_condition    text check (item_condition is null or item_condition in ('unopened','good','damaged','not_as_described')),
  received_at       timestamptz,
  restocked_at      timestamptz,     -- set once when stock is credited back (never twice, see inventory_movements)
  is_demo           boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (return_request_id, order_item_id),
  check (restocked_at is null or received_at is not null)   -- restock only after the item is marked received
);
create index if not exists return_items_order_item_idx on public.return_items (order_item_id);

-- Refunds. "Refund pending" is a filter over status = 'pending' (PART 3.3), not a payment status.
create table if not exists public.refunds (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null references public.orders(id) on delete restrict,
  payment_id         uuid references public.payments(id) on delete restrict,
  return_request_id  uuid references public.return_requests(id) on delete set null,
  amount_minor       bigint not null check (amount_minor > 0),
  status             text not null default 'pending' check (status in ('pending','processing','processed','failed')),
  reason             text,
  provider_refund_id text,
  failure_reason     text,
  initiated_by       uuid references auth.users(id) on delete set null,
  processed_at       timestamptz,
  idempotency_key    uuid not null unique,
  is_demo            boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (status <> 'processed' or processed_at is not null)
);
create unique index if not exists refunds_provider_refund_idx
  on public.refunds (provider_refund_id) where provider_refund_id is not null;
create index if not exists refunds_order_idx on public.refunds (order_id);
create index if not exists refunds_payment_idx on public.refunds (payment_id);
create index if not exists refunds_return_idx on public.refunds (return_request_id);
create index if not exists refunds_pending_idx on public.refunds (created_at) where status = 'pending';

select private.attach_touch_trigger('public.return_requests');
select private.attach_touch_trigger('public.return_items');
select private.attach_touch_trigger('public.refunds');

-- END OF FILE
