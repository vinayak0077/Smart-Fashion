-- Smart Fashion | Phase 1 | 002 platform
-- Roles, permissions, staff, settings, rate limits, audit log (PART 3.5 "Platform", D13).
-- Roles live here, NEVER on the customer profile. Public signup can never create a staff_members row
-- (no policy allows it; the first Owner is provisioned by a separate one-time script, Phase 1 step 5).

create table if not exists public.roles (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique
              check (key in ('owner','product_manager','order_manager','support_agent','content_manager','analyst')),
  name        text not null,
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.permissions (
  key         text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  description text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.role_permissions (
  role_id        uuid not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (role_id, permission_key)
);
create index if not exists role_permissions_permission_idx on public.role_permissions (permission_key);

-- One role per staff member (decision P1-03). Disabling = is_active false (never delete: history keeps the id).
create table if not exists public.staff_members (
  user_id      uuid primary key references auth.users(id) on delete restrict,
  role_id      uuid not null references public.roles(id) on delete restrict,
  display_name text,
  is_active    boolean not null default true,
  disabled_at  timestamptz,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((is_active and disabled_at is null) or (not is_active and disabled_at is not null))
);
create index if not exists staff_members_role_idx on public.staff_members (role_id);

-- Public settings: readable by everyone (never put anything secret here). Versioned (D35).
create table if not exists public.settings_public (
  key         text primary key check (key ~ '^[a-z0-9_.]+$'),
  value       jsonb not null,
  description text,
  version     integer not null default 1 check (version >= 1),
  updated_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Private settings: NEVER readable by the browser. No SELECT policy and no grants exist for it (see RLS + grants).
create table if not exists public.settings_private (
  key         text primary key check (key ~ '^[a-z0-9_.]+$'),
  value       jsonb not null,
  description text,
  version     integer not null default 1 check (version >= 1),
  updated_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Rate-limit counters. Written only by server code (Edge Functions / security-definer functions).
-- key_hash is a hash of the caller's IP/email/etc, never the raw value.
create table if not exists public.rate_limits (
  id           bigint generated always as identity primary key,
  bucket       text not null,
  key_hash     text not null,
  window_start timestamptz not null,
  hits         integer not null default 1 check (hits >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (bucket, key_hash, window_start)
);
create index if not exists rate_limits_window_idx on public.rate_limits (window_start);

-- Audit log: APPEND-ONLY. Written by triggers (Phase 1 step 3). Only created_at (no updated_at: it never changes).
-- summary holds a before/after summary with no secrets and minimal personal data.
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid,
  actor_role  text,
  action      text not null,
  entity_type text not null,
  entity_id   text,
  summary     jsonb not null default '{}'::jsonb,
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists audit_log_entity_idx on public.audit_log (entity_type, entity_id);
create index if not exists audit_log_occurred_idx on public.audit_log (occurred_at desc);
create index if not exists audit_log_actor_idx on public.audit_log (actor_id);

-- Timestamps and append-only guard
select private.attach_touch_trigger('public.roles');
select private.attach_touch_trigger('public.permissions');
select private.attach_touch_trigger('public.role_permissions');
select private.attach_touch_trigger('public.staff_members');
select private.attach_touch_trigger('public.settings_public', true);
select private.attach_touch_trigger('public.settings_private', true);
select private.attach_touch_trigger('public.rate_limits');
select private.attach_append_only_trigger('public.audit_log');

-- ---------------------------------------------------------------------------
-- Reference data (NOT demo data): the six fixed roles and the permission matrix (D13).
-- Safe to re-run. Changing the matrix later = a new migration.
-- ---------------------------------------------------------------------------
insert into public.roles (key, name, description) values
  ('owner',           'Owner',           'Full access, including staff and settings'),
  ('product_manager', 'Product Manager', 'Catalog, stock and coupons'),
  ('order_manager',   'Order Manager',   'Orders, payments, refunds, returns and shipping'),
  ('support_agent',   'Support Agent',   'Support tickets, returns and read access to orders'),
  ('content_manager', 'Content Manager', 'Articles, pages, banners, navigation and review moderation'),
  ('analyst',         'Analyst',         'Read-only reports and orders')
on conflict (key) do nothing;

insert into public.permissions (key, description) values
  ('catalog.view',       'See draft and archived catalog items'),
  ('catalog.manage',     'Create and edit products, categories, collections, size guides, FAQs, product images'),
  ('inventory.view',     'See stock levels, movements and reservations'),
  ('inventory.manage',   'Adjust stock (through server functions)'),
  ('orders.view',        'See all orders, items and order events'),
  ('orders.manage',      'Move orders through the state machine (through server functions)'),
  ('payments.view',      'See payments, payment events and refunds'),
  ('payments.reconcile', 'Manually reconcile cash-on-delivery payments'),
  ('refunds.manage',     'Create and process refunds'),
  ('returns.view',       'See return requests and return evidence files'),
  ('returns.manage',     'Review and progress return requests'),
  ('support.view',       'See support tickets, messages and support files'),
  ('support.manage',     'Reply to and update support tickets'),
  ('reviews.moderate',   'Moderate product reviews'),
  ('coupons.manage',     'Create and edit coupons'),
  ('shipping.manage',    'Edit shipping zones, rates and serviceable PIN codes'),
  ('tax.manage',         'Edit tax classes'),
  ('settings.manage',    'Edit public and private settings (through server functions)'),
  ('content.manage',     'Articles, content pages, banners, announcement bars, navigation, homepage, content images'),
  ('analytics.view',     'See reports and dashboards'),
  ('customers.view',     'See customer profiles and addresses'),
  ('customers.manage',   'Process account deletion requests'),
  ('staff.manage',       'See staff accounts; disable staff (through server functions)'),
  ('audit.view',         'Read the audit log'),
  ('notifications.view', 'See admin notifications')
on conflict (key) do nothing;

-- Owner gets everything.
insert into public.role_permissions (role_id, permission_key)
select r.id, p.key from public.roles r cross join public.permissions p where r.key = 'owner'
on conflict do nothing;

-- Everyone else: explicit matrix.
insert into public.role_permissions (role_id, permission_key)
select r.id, m.permission_key
from (values
  ('product_manager','catalog.view'), ('product_manager','catalog.manage'),
  ('product_manager','inventory.view'), ('product_manager','inventory.manage'),
  ('product_manager','coupons.manage'), ('product_manager','analytics.view'),
  ('product_manager','notifications.view'),

  ('order_manager','orders.view'), ('order_manager','orders.manage'),
  ('order_manager','payments.view'), ('order_manager','payments.reconcile'),
  ('order_manager','refunds.manage'), ('order_manager','returns.view'),
  ('order_manager','returns.manage'), ('order_manager','shipping.manage'),
  ('order_manager','inventory.view'), ('order_manager','customers.view'),
  ('order_manager','notifications.view'),

  ('support_agent','support.view'), ('support_agent','support.manage'),
  ('support_agent','orders.view'), ('support_agent','returns.view'),
  ('support_agent','returns.manage'), ('support_agent','customers.view'),
  ('support_agent','notifications.view'),

  ('content_manager','content.manage'), ('content_manager','reviews.moderate'),
  ('content_manager','catalog.view'), ('content_manager','notifications.view'),

  ('analyst','analytics.view'), ('analyst','orders.view'),
  ('analyst','catalog.view'), ('analyst','inventory.view'),
  ('analyst','customers.view')
) as m(role_key, permission_key)
join public.roles r on r.key = m.role_key
on conflict do nothing;

-- Technical defaults only. Business values (free-shipping threshold, COD charge, GST) are NOT invented here:
-- the owner sets them in admin; quote_cart (step 3) must treat a missing value as "setup required".
insert into public.settings_public (key, value, description) values
  ('return_window_days',   '7'::jsonb,  'Days after delivery a return may be requested (D17 default; confirm your policy)'),
  ('new_arrivals_days',    '30'::jsonb, 'A product counts as a new arrival for this many days after publishing (D15)')
on conflict (key) do nothing;

insert into public.settings_private (key, value, description) values
  ('stock_reservation_minutes', '30'::jsonb, 'Minutes stock stays reserved for an unpaid order (D10)'),
  ('cod_needs_staff_confirmation', 'false'::jsonb, 'If true, COD orders wait in awaiting_confirmation (PART 3.3)')
on conflict (key) do nothing;

-- END OF FILE
