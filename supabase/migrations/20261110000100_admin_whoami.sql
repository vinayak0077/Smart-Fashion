-- @path: supabase/migrations/20261110000100_admin_whoami.sql
-- Smart Fashion | Phase 7 | admin_whoami
-- One call that tells the admin pages who the signed-in person is: staff or not, role, permissions.
-- Same rule as has_permission(): the answer is only given to a session that passed the second factor (aal2).
-- Anyone else (customers, signed-out visitors, staff who have not verified) gets { "is_staff": false }.
-- Read-only. Used for the sidebar and the page guard; every real action is still checked by has_permission()/RLS.

create or replace function public.admin_whoami()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' and s.user_id is not null then
      jsonb_build_object(
        'is_staff', true,
        'role_key', r.key,
        'display_name', s.display_name,
        'permissions', (
          select coalesce(jsonb_agg(rp.permission_key order by rp.permission_key), '[]'::jsonb)
          from public.role_permissions rp
          where rp.role_id = s.role_id
        )
      )
    else jsonb_build_object('is_staff', false)
  end
  from (select 1) as one
  left join public.staff_members s on s.user_id = (select auth.uid()) and s.is_active
  left join public.roles r on r.id = s.role_id;
$$;

revoke all on function public.admin_whoami() from public, anon;
grant execute on function public.admin_whoami() to authenticated;

-- END OF FILE
