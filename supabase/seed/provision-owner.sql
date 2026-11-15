-- Smart Fashion | Phase 1 step 5 | 006 ONE-TIME script: make the first Owner (the person who runs the shop)
-- This is NOT a demo seed and NOT a migration. Run it ONCE per Supabase project (development, and again later for production), by hand.
-- Public sign-up can never make anyone an administrator; this script, run by you inside your own Supabase project, is the only way.
--
-- BEFORE YOU RUN IT:
--   1. Create the Owner's login. Supabase > Authentication > Users > "Add user" > "Create new user". Type the email and a strong password,
--      and tick "Auto Confirm User". (Or let the person sign up on the website first, once sign-up exists.)
--   2. Edit the ONE line below that says CHANGE-ME: put the same email there (keep the quote marks).
-- HOW TO RUN: Supabase > SQL Editor > New query > paste this whole file > Run.
-- EXPECTED RESULT: a table with one row: your email, role "owner", active = true.
-- IF IT STOPS WITH AN ERROR: read the first line (it says what is wrong in plain words). Fix that and run again. Nothing is half-saved.
--
-- AFTER YOU RUN IT: the admin area (built in Phase 7) will ask the Owner to set up an authenticator app (TOTP) at first login.
-- Admin permissions only work after that second step, so a stolen password alone is not enough.

do $$
declare
  v_email   constant text := 'CHANGE-ME@example.com';      -- <<< EDIT THIS LINE: the Owner's email
  v_name    constant text := 'Owner';                       -- shown in admin; you can change it later
  v_user    uuid;
  v_role    uuid;
begin
  if v_email = 'CHANGE-ME@example.com' then
    raise exception 'STOP: edit the line that says CHANGE-ME and put the Owner''s real email there, then run again.';
  end if;

  select id into v_user from auth.users where lower(email) = lower(v_email) limit 1;
  if v_user is null then
    raise exception 'STOP: no login exists for % yet. Create it in Authentication > Users first (step 1 at the top of this file).', v_email;
  end if;

  select id into v_role from public.roles where key = 'owner';
  if v_role is null then
    raise exception 'STOP: the owner role is missing. The migrations have not been applied completely (check migration 20261031000200_platform.sql).';
  end if;

  if exists (select 1 from public.staff_members sm where sm.role_id = v_role and sm.is_active) then
    raise exception 'STOP: an active Owner already exists. This script is for the very first Owner only. Add other staff from the admin area.';
  end if;

  if exists (select 1 from public.staff_members where user_id = v_user) then
    -- This person is staff already (for example disabled, or another role): turn them into an active Owner.
    update public.staff_members
       set role_id = v_role, is_active = true, disabled_at = null, display_name = coalesce(display_name, v_name)
     where user_id = v_user;
  else
    insert into public.staff_members (user_id, role_id, display_name, is_active) values (v_user, v_role, v_name, true);
  end if;
end $$;

-- Shows the result (changes are also recorded in the audit log by the database).
select u.email, r.key as role, sm.is_active as active
from public.staff_members sm
join public.roles r on r.id = sm.role_id
join auth.users u on u.id = sm.user_id
where r.key = 'owner' and sm.is_active;

-- END OF FILE
