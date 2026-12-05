-- Daftr: role saving and "who am I" context for the API
--
-- my_context(): one call that tells the app who is signed in, their business and
--   what they may do. The backend runs it once per request to check permissions
--   and answer GET /api/organizations/me.
--
-- save_role(): creates or updates a permission group ("role" in the API) and sets
--   its permissions in one transaction, so a role is never left half-saved.

create function public.my_context()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'organization', jsonb_build_object(
      'id', o.id,
      'name', o.name,
      'slug', o.slug,
      'currency', o.currency,
      'plan', o.plan,
      'createdAt', o.created_at
    ),
    'profile', jsonb_build_object(
      'id', p.id,
      'email', p.email,
      'role', p.role,
      'roleId', p.group_id,
      'roleName', g.name
    ),
    'permissions', case
      when p.role = 'owner' then (select coalesce(jsonb_agg(pm.key order by pm.key), '[]'::jsonb) from public.permission pm)
      else (
        select coalesce(jsonb_agg(gp.permission_key order by gp.permission_key), '[]'::jsonb)
        from public.group_permission gp
        where gp.group_id = p.group_id
      )
    end
  )
  from public.profiles p
  join public.organization o on o.id = p.org_id and o.deleted_at is null
  left join public.permission_group g on g.id = p.group_id
  where p.id = (select auth.uid())
$$;

revoke execute on function public.my_context() from public, anon;
grant execute on function public.my_context() to authenticated;

-- p_role_id null creates a role; otherwise updates that role.
-- p_permissions replaces the role's whole permission list.
-- Returns the role id.
create function public.save_role(
  p_role_id uuid,
  p_name text,
  p_description text,
  p_permissions text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_permission('members.manage');
  v_role uuid := p_role_id;
  v_keys text[] := coalesce(p_permissions, '{}');
  v_unknown text;
begin
  select k into v_unknown
  from unnest(v_keys) k
  where not exists (select 1 from public.permission pm where pm.key = k)
  limit 1;
  if v_unknown is not null then
    raise exception 'Unknown permission: %.', v_unknown
      using errcode = '22023', hint = 'permission_unknown';
  end if;

  if v_role is null then
    insert into public.permission_group (org_id, name, description)
    values (v_org, btrim(p_name), nullif(btrim(p_description), ''))
    returning id into v_role;
  else
    update public.permission_group
    set name = btrim(p_name), description = nullif(btrim(p_description), '')
    where id = v_role and org_id = v_org;
    if not found then
      raise exception 'That role does not exist.' using errcode = '22023', hint = 'role_not_found';
    end if;
  end if;

  delete from public.group_permission gp
  where gp.group_id = v_role and gp.permission_key <> all (v_keys);

  insert into public.group_permission (group_id, permission_key)
  select v_role, k from unnest(v_keys) k
  on conflict do nothing;

  return v_role;
end;
$$;

revoke execute on function public.save_role(uuid, text, text, text[]) from public, anon;
grant execute on function public.save_role(uuid, text, text, text[]) to authenticated;
