-- Smart Fashion | Phase 1 | 001 foundation
-- Shared helpers used by every later migration. Contains no business data.
-- Conventions (PART 3.5): created_at/updated_at on every table, version column where D35 requires it.
-- Money columns are bigint paise and end in _minor (D05).

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

-- Plain updated_at stamp.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- D35 optimistic locking: every UPDATE bumps version by one.
-- The app updates with "... where id = $1 and version = $loaded"; zero rows updated => CONFLICT_VERSION.
create or replace function public.bump_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end;
$$;

-- Append-only guard (audit_log, order_events, inventory_movements). Blocks UPDATE and DELETE
-- for every role, including service_role. TRUNCATE is revoked in the grants migration.
create or replace function private.forbid_modification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'table % is append-only', tg_table_name using errcode = '42501';
end;
$$;

-- Attach the right touch trigger to a table. p_versioned = true for D35 tables.
create or replace function private.attach_touch_trigger(p_table regclass, p_versioned boolean default false)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_name text := (select c.relname from pg_catalog.pg_class c where c.oid = p_table);
begin
  execute format('drop trigger if exists %I on %s', 'trg_' || v_name || '_touch', p_table);
  execute format(
    'create trigger %I before update on %s for each row execute function %s',
    'trg_' || v_name || '_touch', p_table,
    case when p_versioned then 'public.bump_version()' else 'public.set_updated_at()' end
  );
end;
$$;

-- Attach the append-only guard to a table.
create or replace function private.attach_append_only_trigger(p_table regclass)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_name text := (select c.relname from pg_catalog.pg_class c where c.oid = p_table);
begin
  execute format('drop trigger if exists %I on %s', 'trg_' || v_name || '_append_only', p_table);
  execute format(
    'create trigger %I before update or delete on %s for each row execute function private.forbid_modification()',
    'trg_' || v_name || '_append_only', p_table
  );
end;
$$;

-- END OF FILE
