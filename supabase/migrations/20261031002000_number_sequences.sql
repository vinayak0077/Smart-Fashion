-- Smart Fashion | Phase 1 step 3 part B | 001 order, invoice and ticket numbers (P1-08, CONTRACTS 6b rule 5)
--   Order number   SF-100001, SF-100002 ...   (sequence; gaps are harmless)
--   Ticket number  TK-100001 ...              (sequence)
--   Invoice number SF/2026-27/000001 ...      (counter table, restarts each Indian financial year, April-March)
--     GST invoices must run without gaps, so invoices use a counter row that is locked and bumped inside the caller's
--     transaction: if that transaction rolls back, the number is NOT used up. (A plain sequence would leave a hole.)
-- orders.order_number and support_requests.ticket_number get these as their DEFAULT, so nobody can forget to set them.
-- Server only: browser roles cannot insert into those tables anyway.

create sequence if not exists private.order_number_seq  start 100001;
create sequence if not exists private.ticket_number_seq start 100001;

create table if not exists private.number_counters (
  counter_key text primary key,
  last_value  bigint not null default 0 check (last_value >= 0),
  updated_at  timestamptz not null default now()
);

create or replace function private.next_order_number()
returns text
language sql
volatile
set search_path = ''
as $$ select 'SF-' || nextval('private.order_number_seq')::text $$;

create or replace function private.next_ticket_number()
returns text
language sql
volatile
set search_path = ''
as $$ select 'TK-' || nextval('private.ticket_number_seq')::text $$;

-- Next invoice number for the financial year that contains p_at (India time).
create or replace function private.next_invoice_number(p_at timestamptz default now())
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_local timestamp := p_at at time zone 'Asia/Kolkata';
  v_start integer   := case when extract(month from v_local) >= 4 then extract(year from v_local)::integer
                            else extract(year from v_local)::integer - 1 end;
  v_fy    text      := v_start::text || '-' || lpad(((v_start + 1) % 100)::text, 2, '0');
  v_n     bigint;
begin
  insert into private.number_counters as c (counter_key, last_value)
  values ('invoice_' || v_fy, 1)
  on conflict (counter_key) do update set last_value = c.last_value + 1, updated_at = now()
  returning c.last_value into v_n;
  return 'SF/' || v_fy || '/' || lpad(v_n::text, 6, '0');
end;
$$;

-- Give an order its invoice number once. Safe to call twice (returns the same number). Server only.
create or replace function public.assign_invoice_number(p_order_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_existing text;
  v_number   text;
begin
  select o.invoice_number into v_existing from public.orders o where o.id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND: order not found' using errcode = 'P0002';
  end if;
  if v_existing is not null then
    return v_existing;
  end if;
  v_number := private.next_invoice_number(now());
  update public.orders o set invoice_number = v_number, invoice_issued_at = now() where o.id = p_order_id;
  return v_number;
end;
$$;

-- Defaults on the two tables (re-runnable).
alter table public.orders           alter column order_number  set default private.next_order_number();
alter table public.support_requests alter column ticket_number set default private.next_ticket_number();

-- Permissions: server code only.
revoke all on table private.number_counters from public, anon, authenticated;
revoke all on sequence private.order_number_seq, private.ticket_number_seq from public, anon, authenticated;
revoke all on function private.next_order_number() from public, anon, authenticated;
revoke all on function private.next_ticket_number() from public, anon, authenticated;
revoke all on function private.next_invoice_number(timestamptz) from public, anon, authenticated;
revoke all on function public.assign_invoice_number(uuid) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.next_order_number() to service_role;
grant execute on function private.next_ticket_number() to service_role;
grant usage on sequence private.order_number_seq, private.ticket_number_seq to service_role;   -- needed to evaluate the column defaults
grant execute on function public.assign_invoice_number(uuid) to service_role;

-- END OF FILE
