-- Smart Fashion | Phase 1 step 4 | staff management functions (used only by the Edge Function admin-staff-actions)
-- Each function does its whole job in ONE database transaction: check, change, write the audit_log row.
-- Rules enforced here (the Edge Function checks the caller's permission 'staff.manage' + second factor first):
--   * the acting person must be an ACTIVE staff member;
--   * only an Owner may create, change or disable an Owner;
--   * nobody can change their own role or disable themselves;
--   * the last active Owner can never be disabled or demoted (checked under a lock, so two admins cannot race).
-- Errors start with a code: VALIDATION_FAILED, FORBIDDEN, NOT_FOUND.
-- Server only (service_role). Safe to re-run.
-- Note: if migration 002200 also audits staff_members, one change may produce two audit rows (one generic, one named
-- like 'staff.disable'). That is harmless; the named row is the one to read.

create or replace function private.staff_actor_role(p_actor uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_role text;
begin
  select r.key into v_role
  from public.staff_members sm
  join public.roles r on r.id = sm.role_id
  where sm.user_id = p_actor and sm.is_active;
  if v_role is null then
    raise exception 'FORBIDDEN: not an active staff member' using errcode = 'P0001';
  end if;
  return v_role;
end;
$$;

create or replace function private.staff_audit(p_actor uuid, p_actor_role text, p_action text, p_target uuid, p_summary jsonb)
returns void
language sql
set search_path = ''
as $$
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, summary)
  values (p_actor, p_actor_role, p_action, 'staff_members', p_target::text, coalesce(p_summary, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- add a staff member (the auth user already exists: the Edge Function invited them or they signed up)
-- ---------------------------------------------------------------------------
create or replace function public.admin_staff_add(p_actor uuid, p_user_id uuid, p_role_key text, p_display_name text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_role_id    uuid;
begin
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  perform pg_advisory_xact_lock(hashtext('sf_staff_guard'));
  v_actor_role := private.staff_actor_role(p_actor);

  select r.id into v_role_id from public.roles r where r.key = p_role_key;
  if v_role_id is null then
    raise exception 'VALIDATION_FAILED: unknown role' using errcode = '22023';
  end if;
  if p_role_key = 'owner' and v_actor_role <> 'owner' then
    raise exception 'FORBIDDEN: only an Owner can create an Owner' using errcode = 'P0001';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'NOT_FOUND: user' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.staff_members sm where sm.user_id = p_user_id) then
    raise exception 'VALIDATION_FAILED: this person is already a staff member' using errcode = '22023';
  end if;

  insert into public.staff_members (user_id, role_id, display_name, is_active, created_by)
  values (p_user_id, v_role_id, nullif(btrim(p_display_name), ''), true, p_actor);

  perform private.staff_audit(p_actor, v_actor_role, 'staff.add', p_user_id, jsonb_build_object('role', p_role_key));
  return jsonb_build_object('user_id', p_user_id, 'role_key', p_role_key, 'is_active', true, 'changed', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- change a staff member's role
-- ---------------------------------------------------------------------------
create or replace function public.admin_staff_set_role(p_actor uuid, p_target uuid, p_role_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor_role  text;
  v_new_role_id uuid;
  v_cur_role    text;
  v_active      boolean;
  v_owners      integer;
begin
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  perform pg_advisory_xact_lock(hashtext('sf_staff_guard'));
  v_actor_role := private.staff_actor_role(p_actor);

  if p_actor = p_target then
    raise exception 'FORBIDDEN: you cannot change your own role' using errcode = 'P0001';
  end if;
  select r.id into v_new_role_id from public.roles r where r.key = p_role_key;
  if v_new_role_id is null then
    raise exception 'VALIDATION_FAILED: unknown role' using errcode = '22023';
  end if;

  select r.key, sm.is_active into v_cur_role, v_active
  from public.staff_members sm join public.roles r on r.id = sm.role_id
  where sm.user_id = p_target;
  if v_cur_role is null then
    raise exception 'NOT_FOUND: staff member' using errcode = 'P0001';
  end if;
  if v_cur_role = p_role_key then
    return jsonb_build_object('user_id', p_target, 'role_key', p_role_key, 'is_active', v_active, 'changed', false);
  end if;
  if (p_role_key = 'owner' or v_cur_role = 'owner') and v_actor_role <> 'owner' then
    raise exception 'FORBIDDEN: only an Owner can change an Owner role' using errcode = 'P0001';
  end if;
  if v_cur_role = 'owner' and v_active then
    select count(*) into v_owners
    from public.staff_members sm join public.roles r on r.id = sm.role_id
    where r.key = 'owner' and sm.is_active;
    if v_owners <= 1 then
      raise exception 'VALIDATION_FAILED: the last active Owner cannot be changed' using errcode = '22023';
    end if;
  end if;

  update public.staff_members sm set role_id = v_new_role_id where sm.user_id = p_target;
  perform private.staff_audit(p_actor, v_actor_role, 'staff.set_role', p_target,
                              jsonb_build_object('before', jsonb_build_object('role', v_cur_role), 'after', jsonb_build_object('role', p_role_key)));
  return jsonb_build_object('user_id', p_target, 'role_key', p_role_key, 'is_active', v_active, 'changed', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- disable / enable a staff member (never deleted: history keeps the id)
-- ---------------------------------------------------------------------------
create or replace function public.admin_staff_set_active(p_actor uuid, p_target uuid, p_active boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_cur_role   text;
  v_active     boolean;
  v_owners     integer;
begin
  perform set_config('app.actor_id', coalesce(p_actor::text, ''), true);
  perform pg_advisory_xact_lock(hashtext('sf_staff_guard'));
  v_actor_role := private.staff_actor_role(p_actor);

  if p_active is null then
    raise exception 'VALIDATION_FAILED: active must be true or false' using errcode = '22023';
  end if;
  if p_actor = p_target and not p_active then
    raise exception 'FORBIDDEN: you cannot disable yourself' using errcode = 'P0001';
  end if;

  select r.key, sm.is_active into v_cur_role, v_active
  from public.staff_members sm join public.roles r on r.id = sm.role_id
  where sm.user_id = p_target;
  if v_cur_role is null then
    raise exception 'NOT_FOUND: staff member' using errcode = 'P0001';
  end if;
  if v_active = p_active then
    return jsonb_build_object('user_id', p_target, 'role_key', v_cur_role, 'is_active', v_active, 'changed', false);
  end if;
  if v_cur_role = 'owner' and v_actor_role <> 'owner' then
    raise exception 'FORBIDDEN: only an Owner can change an Owner' using errcode = 'P0001';
  end if;
  if v_cur_role = 'owner' and v_active and not p_active then
    select count(*) into v_owners
    from public.staff_members sm join public.roles r on r.id = sm.role_id
    where r.key = 'owner' and sm.is_active;
    if v_owners <= 1 then
      raise exception 'VALIDATION_FAILED: the last active Owner cannot be disabled' using errcode = '22023';
    end if;
  end if;

  update public.staff_members sm
     set is_active = p_active,
         disabled_at = case when p_active then null else now() end
   where sm.user_id = p_target;
  perform private.staff_audit(p_actor, v_actor_role, case when p_active then 'staff.enable' else 'staff.disable' end, p_target,
                              jsonb_build_object('role', v_cur_role));
  return jsonb_build_object('user_id', p_target, 'role_key', v_cur_role, 'is_active', p_active, 'changed', true);
end;
$$;

-- Nothing here is for the browser. Close, then open to the server only.
revoke all on function private.staff_actor_role(uuid) from public, anon, authenticated;
revoke all on function private.staff_audit(uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.admin_staff_add(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_staff_set_role(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.admin_staff_set_active(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.admin_staff_add(uuid, uuid, text, text) to service_role;
grant execute on function public.admin_staff_set_role(uuid, uuid, text) to service_role;
grant execute on function public.admin_staff_set_active(uuid, uuid, boolean) to service_role;

-- END OF FILE
