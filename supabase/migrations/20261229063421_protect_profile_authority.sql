-- Direct profile updates may modify presentation fields only. Role and
-- workspace transitions remain available through existing guarded RPCs
-- (SECURITY DEFINER, owned by postgres) and the server's service_role.
-- No data changes; do not broaden RLS or add an alternate privileged API.
begin;
revoke update on table public.profiles from public, anon, authenticated;
revoke update (id, workspace_id, role, created_at) on table public.profiles from public, anon, authenticated;
grant update (first_name, last_name, phone, avatar_url, updated_at) on table public.profiles to authenticated;
-- Fail atomically if inherited privileges still permit changing authority.
do $$
declare
  r text;
  c text;
begin
  foreach r in array array['anon','authenticated'] loop
    foreach c in array array['id','workspace_id','role','created_at'] loop
      if has_column_privilege(r, 'public.profiles', c, 'UPDATE') then
        raise exception 'Direct profile UPDATE privilege remains: %.%', r, c;
      end if;
    end loop;
  end loop;
  if not has_column_privilege('service_role', 'public.profiles', 'role', 'UPDATE')
     or not has_column_privilege('service_role', 'public.profiles', 'workspace_id', 'UPDATE') then
    raise exception 'Unexpected loss of server profile update capability';
  end if;
end $$;
commit;
