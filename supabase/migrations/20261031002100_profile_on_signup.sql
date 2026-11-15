-- Smart Fashion | Phase 1 step 3 part B | 002 profile row for every new sign-up (P1-16a)
-- Carts and wishlists point at profiles(id), so every new auth user needs a profile row.
-- Only the name is copied from the sign-up form (if given). Staff are NOT created here (no staff_members row, ever).
-- The trigger must never block a sign-up: it is written so it does not fail on odd input.
-- Existing users (created before this migration) get a profile row from the backfill at the bottom.

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), '');
  if v_name is not null and length(v_name) > 120 then
    v_name := left(v_name, 120);
  end if;
  insert into public.profiles (id, full_name) values (new.id, v_name) on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Backfill: users who signed up before this trigger existed.
insert into public.profiles (id)
select u.id from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- END OF FILE
