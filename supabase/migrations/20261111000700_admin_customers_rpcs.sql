-- @path: supabase/migrations/20261111000700_admin_customers_rpcs.sql
-- Smart Fashion | Phase 8-F | admin customers functions (PLAN_P8_customers 005)
-- Every browser function checks the permission itself (has_permission also needs the verified second factor, aal2).
--   admin_customers_list(p_query jsonb)                  customers.view   -> { total, counts, rows }
--   admin_customer_get(p_customer_id uuid)               customers.view   -> { customer, addresses, orders, returns, tickets, deletion_requests, events }
--   admin_customer_update_profile(id, name, phone)       customers.manage -> name and phone only (never the email)
--   admin_customer_add_note(id, note)                    customers.manage -> staff-only history row
--   admin_customer_set_status_for(actor, id, to, reason) service_role ONLY. Called by the Edge Function admin-customer-actions,
--                                                        which also blocks or unblocks the login. Not callable from the browser.
-- New: profiles.account_status (active | restricted | disabled) + reason/changed columns; table customer_events (append-only, staff only).
-- Rules kept: no password, token or auth secret is ever read; staff can never change the email; a customer can never change
-- their own status (guard trigger); every change writes a customer_events row AND an audit_log row.
-- Lifetime value = total of ELIGIBLE orders minus their processed refunds. Eligible = not pending_payment / awaiting_confirmation /
-- cancelled / expired, and (paid, partly refunded, refunded, or delivered).
-- Errors: FORBIDDEN, NOT_FOUND, VALIDATION_FAILED (same "CODE: text" style as the orders functions).
-- Safe to re-run (create or replace, if not exists).

-- ---------------------------------------------------------------------------------------------------------------------
alter table public.profiles add column if not exists account_status text not null default 'active';
alter table public.profiles add column if not exists status_reason text;
alter table public.profiles add column if not exists status_changed_at timestamptz;
alter table public.profiles add column if not exists status_changed_by uuid references auth.users(id) on delete set null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_account_status_check' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_account_status_check check (account_status in ('active', 'restricted', 'disabled'));
  end if;
end $$;
create index if not exists profiles_account_status_idx on public.profiles (account_status) where account_status <> 'active';

-- A customer must never change their own status from the browser.
create or replace function private.profiles_guard_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and (new.account_status is distinct from old.account_status
          or new.status_reason is distinct from old.status_reason
          or new.status_changed_at is distinct from old.status_changed_at
          or new.status_changed_by is distinct from old.status_changed_by) then
    raise exception 'FORBIDDEN: the account status cannot be changed from here' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_profiles_guard_status on public.profiles;
create trigger trg_profiles_guard_status before update on public.profiles
  for each row execute function private.profiles_guard_status();

-- Staff history for a customer. APPEND-ONLY, staff only (RLS on, no policy, no grant: only the functions below touch it).
-- No foreign key on purpose: the history must survive if the profile is ever removed.
create table if not exists public.customer_events (
  id          bigint generated always as identity primary key,
  customer_id uuid not null,
  event_type  text not null check (event_type in ('note', 'status_change', 'profile_edit')),
  reason      text,
  from_status text,
  to_status   text,
  actor_id    uuid,
  metadata    jsonb not null default '{}'::jsonb,
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists customer_events_customer_idx on public.customer_events (customer_id, created_at desc);
alter table public.customer_events enable row level security;
revoke all on public.customer_events from public, anon, authenticated;
select private.attach_append_only_trigger('public.customer_events');

-- ---------------------------------------------------------------------------------------------------------------------
-- Order count, lifetime value and last order for one customer (shared by the list and the details page).
create or replace function private.customer_stats(p_user uuid)
returns table (order_count integer, lifetime_value_minor bigint, last_order_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select
    (select count(*)::int from public.orders o
      where o.user_id = p_user and o.order_status not in ('pending_payment', 'expired')),
    greatest(
      coalesce((select sum(o.total_minor) from public.orders o
                 where o.user_id = p_user
                   and o.order_status not in ('pending_payment', 'awaiting_confirmation', 'cancelled', 'expired')
                   and (o.payment_status in ('paid', 'partially_refunded', 'refunded') or o.order_status = 'delivered')), 0)
      - coalesce((select sum(f.amount_minor) from public.refunds f join public.orders o on o.id = f.order_id
                   where o.user_id = p_user and f.status = 'processed'
                     and o.order_status not in ('pending_payment', 'awaiting_confirmation', 'cancelled', 'expired')
                     and (o.payment_status in ('paid', 'partially_refunded', 'refunded') or o.order_status = 'delivered')), 0),
      0)::bigint,
    (select max(o.placed_at) from public.orders o
      where o.user_id = p_user and o.order_status not in ('pending_payment', 'expired'));
$$;
revoke all on function private.customer_stats(uuid) from public, anon, authenticated;

-- One audit_log row (same columns the audit trigger writes). Never put free text or contact details in p_summary.
create or replace function private.customer_audit(p_actor uuid, p_action text, p_entity_type text, p_entity_id text, p_summary jsonb, p_demo boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_role text;
begin
  if p_actor is not null then
    select r.key into v_role
      from public.staff_members s join public.roles r on r.id = s.role_id
     where s.user_id = p_actor;
  end if;
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, summary, is_demo)
  values (p_actor, v_role, p_action, p_entity_type, p_entity_id, p_summary, coalesce(p_demo, false));
end;
$$;
revoke all on function private.customer_audit(uuid, text, text, text, jsonb, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_customers_list(p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q      jsonb := coalesce(p_query, '{}'::jsonb);
  v_search text  := left(btrim(coalesce(v_q->>'search', '')), 80);
  v_pat    text;
  v_filter text  := coalesce(v_q->>'filter', 'all');
  v_sort   text  := coalesce(v_q->>'sort', 'created_at');
  v_dir    text  := case when v_q->>'direction' = 'asc' then 'asc' else 'desc' end;
  v_page   int   := case when v_q->>'page' ~ '^[0-9]{1,6}$' then greatest((v_q->>'page')::int, 1) else 1 end;
  v_size   int   := case when v_q->>'page_size' ~ '^[0-9]{1,5}$' then least(greatest((v_q->>'page_size')::int, 1), 5000) else 25 end;
  v_result jsonb;
begin
  if not public.has_permission('customers.view') then
    raise exception 'FORBIDDEN: you cannot view customers' using errcode = '42501';
  end if;
  if v_filter not in ('all', 'active', 'restricted', 'disabled', 'deletion_requested', 'new_30d', 'has_orders', 'no_orders') then
    v_filter := 'all';
  end if;
  if v_sort not in ('created_at', 'name', 'email', 'order_count', 'lifetime_value', 'last_order_at') then
    v_sort := 'created_at';
  end if;
  v_pat := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  with base as (
    select p.id,
           coalesce(nullif(btrim(p.full_name), ''), '') as name,
           coalesce(u.email::text, '') as email,
           p.phone,
           p.created_at,
           p.account_status,
           s.order_count,
           s.lifetime_value_minor,
           s.last_order_at,
           (p.created_at > now() - interval '30 days') as f_new,
           exists (select 1 from public.account_deletion_requests d
                    where d.user_id = p.id and d.status in ('requested', 'processing')) as f_deletion,
           exists (select 1 from public.return_requests r
                    where r.user_id = p.id and r.status in ('submitted', 'under_review', 'approved', 'item_received')) as f_return,
           exists (select 1 from public.support_requests t
                    where t.user_id = p.id and t.status in ('open', 'pending_customer', 'pending_staff')) as f_ticket
      from public.profiles p
      join auth.users u on u.id = p.id
      left join lateral private.customer_stats(p.id) s on true
     where v_search = ''
        or p.full_name ilike v_pat
        or u.email::text ilike v_pat
        or p.phone ilike v_pat
  ),
  matched as (
    select b.* from base b
     where case v_filter
             when 'all' then true
             when 'active' then b.account_status = 'active'
             when 'restricted' then b.account_status = 'restricted'
             when 'disabled' then b.account_status = 'disabled'
             when 'deletion_requested' then b.f_deletion
             when 'new_30d' then b.f_new
             when 'has_orders' then b.order_count > 0
             when 'no_orders' then b.order_count = 0
             else true
           end
  ),
  ranked as (
    select m.*,
           row_number() over (order by
             case when v_sort = 'name'           and v_dir = 'asc'  then lower(m.name) end asc,
             case when v_sort = 'name'           and v_dir = 'desc' then lower(m.name) end desc,
             case when v_sort = 'email'          and v_dir = 'asc'  then lower(m.email) end asc,
             case when v_sort = 'email'          and v_dir = 'desc' then lower(m.email) end desc,
             case when v_sort = 'order_count'    and v_dir = 'asc'  then m.order_count end asc,
             case when v_sort = 'order_count'    and v_dir = 'desc' then m.order_count end desc,
             case when v_sort = 'lifetime_value' and v_dir = 'asc'  then m.lifetime_value_minor end asc,
             case when v_sort = 'lifetime_value' and v_dir = 'desc' then m.lifetime_value_minor end desc,
             case when v_sort = 'last_order_at'  and v_dir = 'asc'  then m.last_order_at end asc nulls last,
             case when v_sort = 'last_order_at'  and v_dir = 'desc' then m.last_order_at end desc nulls last,
             case when v_sort = 'created_at'     and v_dir = 'asc'  then m.created_at end asc,
             case when v_sort = 'created_at'     and v_dir = 'desc' then m.created_at end desc,
             m.created_at desc, m.id) as rn
      from matched m
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'counts', (select jsonb_build_object(
                 'all', count(*),
                 'active', count(*) filter (where account_status = 'active'),
                 'restricted', count(*) filter (where account_status = 'restricted'),
                 'disabled', count(*) filter (where account_status = 'disabled'),
                 'deletion_requested', count(*) filter (where f_deletion),
                 'new_30d', count(*) filter (where f_new),
                 'has_orders', count(*) filter (where order_count > 0),
                 'no_orders', count(*) filter (where order_count = 0)
               ) from base),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', r.id, 'name', r.name, 'email', r.email, 'phone', r.phone, 'created_at', r.created_at,
                 'account_status', r.account_status, 'order_count', r.order_count,
                 'lifetime_value_minor', r.lifetime_value_minor, 'last_order_at', r.last_order_at,
                 'deletion_requested', r.f_deletion, 'has_open_return', r.f_return, 'has_open_ticket', r.f_ticket)
               order by r.rn)
               from ranked r
              where r.rn > (v_page - 1) * v_size and r.rn <= v_page * v_size), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_customer_get(p_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer jsonb;
begin
  if not public.has_permission('customers.view') then
    raise exception 'FORBIDDEN: you cannot view customers' using errcode = '42501';
  end if;

  select jsonb_build_object(
           'id', p.id,
           'name', coalesce(nullif(btrim(p.full_name), ''), ''),
           'email', coalesce(u.email::text, ''),
           'email_confirmed', (u.email_confirmed_at is not null),
           'last_sign_in_at', u.last_sign_in_at,
           'phone', p.phone,
           'marketing_opt_in', p.marketing_opt_in,
           'created_at', p.created_at,
           'updated_at', p.updated_at,
           'anonymized_at', p.anonymized_at,
           'account_status', p.account_status,
           'status_reason', p.status_reason,
           'status_changed_at', p.status_changed_at,
           'is_demo', p.is_demo,
           'order_count', s.order_count,
           'lifetime_value_minor', s.lifetime_value_minor,
           'last_order_at', s.last_order_at,
           'deletion_requested', exists (select 1 from public.account_deletion_requests d
                                          where d.user_id = p.id and d.status in ('requested', 'processing')),
           'is_staff', exists (select 1 from public.staff_members sm where sm.user_id = p.id))
    into v_customer
    from public.profiles p
    join auth.users u on u.id = p.id
    left join lateral private.customer_stats(p.id) s on true
   where p.id = p_customer_id;

  if v_customer is null then
    raise exception 'NOT_FOUND: customer not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'customer', v_customer,
    'addresses', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', a.id, 'label', a.label, 'full_name', a.full_name, 'phone', a.phone, 'line1', a.line1, 'line2', a.line2,
                    'landmark', a.landmark, 'city', a.city, 'state', a.state, 'pincode', a.pincode,
                    'is_default_shipping', a.is_default_shipping, 'is_default_billing', a.is_default_billing)
                    order by a.is_default_shipping desc, a.created_at)
                  from public.addresses a where a.user_id = p_customer_id and a.deleted_at is null), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(x.j order by x.placed_at desc) from (
                    select o.placed_at,
                           jsonb_build_object('id', o.id, 'order_number', o.order_number, 'placed_at', o.placed_at,
                             'total_minor', o.total_minor, 'order_status', o.order_status, 'payment_status', o.payment_status,
                             'payment_method', o.payment_method,
                             'item_count', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id)::int) as j
                      from public.orders o where o.user_id = p_customer_id
                     order by o.placed_at desc limit 50) x), '[]'::jsonb),
    'returns', coalesce((select jsonb_agg(x.j order by x.created_at desc) from (
                    select r.created_at,
                           jsonb_build_object('id', r.id, 'order_id', r.order_id, 'order_number', o.order_number,
                             'request_type', r.request_type, 'status', r.status, 'created_at', r.created_at) as j
                      from public.return_requests r join public.orders o on o.id = r.order_id
                     where r.user_id = p_customer_id
                     order by r.created_at desc limit 50) x), '[]'::jsonb),
    'tickets', coalesce((select jsonb_agg(x.j order by x.created_at desc) from (
                    select t.created_at,
                           jsonb_build_object('id', t.id, 'ticket_number', t.ticket_number, 'subject', t.subject, 'category', t.category,
                             'status', t.status, 'priority', t.priority, 'created_at', t.created_at,
                             'last_message_at', t.last_message_at) as j
                      from public.support_requests t where t.user_id = p_customer_id
                     order by t.created_at desc limit 50) x), '[]'::jsonb),
    'deletion_requests', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', d.id, 'status', d.status, 'reason', d.reason, 'requested_at', d.requested_at,
                    'scheduled_for', d.scheduled_for) order by d.requested_at desc)
                  from public.account_deletion_requests d where d.user_id = p_customer_id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', e.id, 'event_type', e.event_type, 'reason', e.reason, 'from_status', e.from_status,
                    'to_status', e.to_status, 'actor_id', e.actor_id,
                    'actor_name', (select sm.display_name from public.staff_members sm where sm.user_id = e.actor_id),
                    'metadata', e.metadata, 'created_at', e.created_at) order by e.created_at desc, e.id desc)
                  from public.customer_events e where e.customer_id = p_customer_id), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_customer_update_profile(p_customer_id uuid, p_name text, p_phone text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name   text := btrim(coalesce(p_name, ''));
  v_phone  text := nullif(regexp_replace(btrim(coalesce(p_phone, '')), '[ -]', '', 'g'), '');
  v_old    public.profiles%rowtype;
  v_fields text[] := '{}';
begin
  if not public.has_permission('customers.manage') then
    raise exception 'FORBIDDEN: you cannot change customers' using errcode = '42501';
  end if;
  if length(v_name) < 1 or length(v_name) > 100 then
    raise exception 'VALIDATION_FAILED: the name needs 1 to 100 characters' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{7,15}$' then
    raise exception 'VALIDATION_FAILED: the phone needs 7 to 15 digits' using errcode = '22023';
  end if;
  select * into v_old from public.profiles where id = p_customer_id for update;
  if not found then
    raise exception 'NOT_FOUND: customer not found' using errcode = 'P0002';
  end if;
  if v_old.anonymized_at is not null then
    raise exception 'VALIDATION_FAILED: this account was anonymized and cannot be edited' using errcode = '22023';
  end if;

  if v_old.full_name is distinct from v_name then v_fields := array_append(v_fields, 'name'::text); end if;
  if v_old.phone is distinct from v_phone then v_fields := array_append(v_fields, 'phone'::text); end if;
  if cardinality(v_fields) = 0 then
    return jsonb_build_object('customer_id', p_customer_id, 'name', v_old.full_name, 'phone', v_old.phone, 'changed', false);
  end if;

  update public.profiles set full_name = v_name, phone = v_phone where id = p_customer_id;
  insert into public.customer_events (customer_id, event_type, actor_id, metadata, is_demo)
  values (p_customer_id, 'profile_edit', auth.uid(), jsonb_build_object('fields', to_jsonb(v_fields)), v_old.is_demo);
  perform private.customer_audit(auth.uid(), 'update', 'profiles', p_customer_id::text,
                                 jsonb_build_object('before', '{}'::jsonb, 'after', jsonb_build_object('changed_fields', to_jsonb(v_fields))),
                                 v_old.is_demo);
  return jsonb_build_object('customer_id', p_customer_id, 'name', v_name, 'phone', v_phone, 'changed', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_customer_add_note(p_customer_id uuid, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_demo boolean;
  v_id   bigint;
begin
  if not public.has_permission('customers.manage') then
    raise exception 'FORBIDDEN: you cannot change customers' using errcode = '42501';
  end if;
  if length(v_note) < 1 or length(v_note) > 1000 then
    raise exception 'VALIDATION_FAILED: the note needs 1 to 1000 characters' using errcode = '22023';
  end if;
  select p.is_demo into v_demo from public.profiles p where p.id = p_customer_id;
  if not found then
    raise exception 'NOT_FOUND: customer not found' using errcode = 'P0002';
  end if;
  insert into public.customer_events (customer_id, event_type, reason, actor_id, is_demo)
  values (p_customer_id, 'note', v_note, auth.uid(), v_demo)
  returning id into v_id;
  perform private.customer_audit(auth.uid(), 'insert', 'customer_notes', p_customer_id::text,
                                 jsonb_build_object('before', '{}'::jsonb, 'after', jsonb_build_object('event_id', v_id)), v_demo);
  return jsonb_build_object('customer_id', p_customer_id, 'event_id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Status change. Only the Edge Function admin-customer-actions (service_role) calls this, because blocking the login needs the
-- service-role key. The actor is checked here against the staff tables; the second factor was checked by the Edge Function.
create or replace function public.admin_customer_set_status_for(p_actor uuid, p_customer uuid, p_to text, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_from   text;
  v_demo   boolean;
begin
  if p_actor is null or not exists (
       select 1 from public.staff_members sm
         join public.role_permissions rp on rp.role_id = sm.role_id
        where sm.user_id = p_actor and sm.is_active and rp.permission_key = 'customers.manage') then
    raise exception 'FORBIDDEN: you cannot change customers' using errcode = '42501';
  end if;
  if p_to is null or p_to not in ('active', 'restricted', 'disabled') then
    raise exception 'VALIDATION_FAILED: choose a valid status' using errcode = '22023';
  end if;
  if p_actor = p_customer then
    raise exception 'VALIDATION_FAILED: you cannot change your own account status' using errcode = '22023';
  end if;
  select p.account_status, p.is_demo into v_from, v_demo from public.profiles p where p.id = p_customer for update;
  if not found then
    raise exception 'NOT_FOUND: customer not found' using errcode = 'P0002';
  end if;
  if p_to = v_from then
    return jsonb_build_object('customer_id', p_customer, 'from_status', v_from, 'to_status', p_to, 'changed', false);
  end if;
  if p_to <> 'active' and (length(v_reason) < 5 or length(v_reason) > 500) then
    raise exception 'VALIDATION_FAILED: the reason needs 5 to 500 characters' using errcode = '22023';
  end if;
  if p_to = 'disabled' and exists (select 1 from public.staff_members sm where sm.user_id = p_customer) then
    raise exception 'VALIDATION_FAILED: staff accounts are managed on the Staff page' using errcode = '22023';
  end if;

  update public.profiles
     set account_status = p_to,
         status_reason = case when p_to = 'active' then null else v_reason end,
         status_changed_at = now(),
         status_changed_by = p_actor
   where id = p_customer;
  insert into public.customer_events (customer_id, event_type, reason, from_status, to_status, actor_id, is_demo)
  values (p_customer, 'status_change', nullif(v_reason, ''), v_from, p_to, p_actor, v_demo);
  perform private.customer_audit(p_actor, 'update', 'profiles', p_customer::text,
                                 jsonb_build_object('before', jsonb_build_object('account_status', v_from),
                                                    'after', jsonb_build_object('account_status', p_to)), v_demo);
  return jsonb_build_object('customer_id', p_customer, 'from_status', v_from, 'to_status', p_to, 'changed', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function public.admin_customers_list(jsonb) from public, anon;
revoke all on function public.admin_customer_get(uuid) from public, anon;
revoke all on function public.admin_customer_update_profile(uuid, text, text) from public, anon;
revoke all on function public.admin_customer_add_note(uuid, text) from public, anon;
revoke all on function public.admin_customer_set_status_for(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_customers_list(jsonb) to authenticated;
grant execute on function public.admin_customer_get(uuid) to authenticated;
grant execute on function public.admin_customer_update_profile(uuid, text, text) to authenticated;
grant execute on function public.admin_customer_add_note(uuid, text) to authenticated;
grant execute on function public.admin_customer_set_status_for(uuid, uuid, text, text) to service_role;

-- END OF FILE
