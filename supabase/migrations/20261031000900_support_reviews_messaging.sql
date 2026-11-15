-- Smart Fashion | Phase 1 | 009 support, reviews, email outbox, notifications
-- D16 reviews (verified purchasers only; eligibility is checked by a function in step 3),
-- support tickets with internal notes (is_internal), email outbox (D20), admin notifications.

create table if not exists public.support_requests (
  id              uuid primary key default gen_random_uuid(),
  ticket_number   text not null unique check (ticket_number ~ '^[A-Z0-9-]{3,32}$'),   -- supplied by a function (step 3)
  user_id         uuid references public.profiles(id) on delete set null,
  order_id        uuid references public.orders(id) on delete set null,
  name            text not null check (length(btrim(name)) > 0),
  email           text not null check (position('@' in email) > 1),
  phone           text check (phone is null or phone ~ '^\+?[0-9 ()-]{7,20}$'),
  subject         text not null check (length(btrim(subject)) between 1 and 200),
  category        text not null default 'general'
                  check (category in ('general','order','payment','shipping','return','product','account','other')),
  status          text not null default 'open'
                  check (status in ('open','pending_customer','pending_staff','resolved','closed')),
  priority        text not null default 'normal' check (priority in ('low','normal','high')),
  assigned_to     uuid references auth.users(id) on delete set null,
  idempotency_key uuid not null unique,
  last_message_at timestamptz not null default now(),
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists support_requests_user_idx on public.support_requests (user_id, created_at desc);
create index if not exists support_requests_order_idx on public.support_requests (order_id);
create index if not exists support_requests_status_idx on public.support_requests (status, last_message_at desc);
create index if not exists support_requests_assigned_idx on public.support_requests (assigned_to);

create table if not exists public.support_messages (
  id               uuid primary key default gen_random_uuid(),
  request_id       uuid not null references public.support_requests(id) on delete cascade,
  author_type      text not null check (author_type in ('customer','staff','system')),
  author_id        uuid,
  body             text not null check (length(btrim(body)) between 1 and 10000),
  is_internal      boolean not null default false,          -- internal notes are NEVER shown to the customer
  attachment_paths text[] not null default '{}',            -- files in the private support-files bucket
  email_status     text not null default 'not_applicable'
                   check (email_status in ('not_applicable','not_sent','queued','sent','failed')),
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (not is_internal or author_type = 'staff')           -- only staff write internal notes
);
create index if not exists support_messages_request_idx on public.support_messages (request_id, created_at);

-- Reviews (D16). One per product per customer. Public ratings = approved reviews only (cache trigger in step 3).
create table if not exists public.reviews (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid not null references public.products(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  order_item_id   uuid not null references public.order_items(id) on delete restrict,   -- the delivered item that proves purchase
  rating          integer not null check (rating between 1 and 5),
  title           text check (title is null or length(title) <= 120),
  body            text check (body is null or length(body) <= 4000),
  status          text not null default 'pending' check (status in ('pending','approved','hidden','rejected')),
  moderated_by    uuid references auth.users(id) on delete set null,
  moderated_at    timestamptz,
  moderation_note text,
  edited_at       timestamptz,
  idempotency_key uuid not null unique,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (product_id, user_id)
);
create index if not exists reviews_product_idx on public.reviews (product_id, status);
create index if not exists reviews_user_idx on public.reviews (user_id);
create index if not exists reviews_order_item_idx on public.reviews (order_item_id);
create index if not exists reviews_pending_idx on public.reviews (created_at) where status = 'pending';

-- Email outbox (D20). Written and read ONLY by server code. dedupe_key stops the same email being queued twice.
create table if not exists public.email_outbox (
  id               uuid primary key default gen_random_uuid(),
  template         text not null,
  to_email         text not null check (position('@' in to_email) > 1),
  to_user_id       uuid references auth.users(id) on delete set null,
  related_order_id uuid references public.orders(id) on delete set null,
  payload          jsonb not null default '{}'::jsonb,
  status           text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped')),
  attempts         integer not null default 0 check (attempts >= 0),
  next_attempt_at  timestamptz not null default now(),
  last_error       text,                                    -- short, sanitised message only
  sent_at          timestamptz,
  dedupe_key       text unique,
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists email_outbox_due_idx on public.email_outbox (next_attempt_at) where status in ('queued','failed');
create index if not exists email_outbox_order_idx on public.email_outbox (related_order_id);
create index if not exists email_outbox_user_idx on public.email_outbox (to_user_id);

-- Admin notifications. A staff member sees a row when they hold required_permission.
create table if not exists public.notifications (
  id                  uuid primary key default gen_random_uuid(),
  type                text not null,
  title               text not null,
  body                text,
  severity            text not null default 'info' check (severity in ('info','warning','critical')),
  required_permission text not null references public.permissions(key) on delete restrict,
  order_id            uuid references public.orders(id) on delete set null,
  entity_type         text,
  entity_id           text,
  is_read             boolean not null default false,
  read_by             uuid references auth.users(id) on delete set null,
  read_at             timestamptz,
  resolved_at         timestamptz,
  is_demo             boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists notifications_inbox_idx on public.notifications (required_permission, created_at desc) where resolved_at is null;
create index if not exists notifications_order_idx on public.notifications (order_id);

select private.attach_touch_trigger('public.support_requests');
select private.attach_touch_trigger('public.support_messages');
select private.attach_touch_trigger('public.reviews');
select private.attach_touch_trigger('public.email_outbox');
select private.attach_touch_trigger('public.notifications');

-- END OF FILE
