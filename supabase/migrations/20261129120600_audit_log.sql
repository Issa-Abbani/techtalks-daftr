-- Daftr: audit log
-- One trigger function records inserts, updates and deletes on the tables people
-- edit by hand. Stock and sales are not audited here: stock_movement and the void
-- fields on sale are already their full history.
--
-- For updates, `changes` holds only the columns that changed, as
-- { "column": { "old": ..., "new": ... } }. Inserts and deletes store the whole row.

create function private.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_org uuid;
  v_entity uuid;
  v_user uuid;
  v_changes jsonb;
begin
  v_org := case tg_table_name
    when 'organization' then (v_row ->> 'id')::uuid
    when 'group_permission' then (
      select g.org_id from public.permission_group g where g.id = (v_row ->> 'group_id')::uuid
    )
    else (v_row ->> 'org_id')::uuid
  end;

  -- The business is being deleted (this row is going with it): nothing to log against.
  if v_org is null or not exists (select 1 from public.organization o where o.id = v_org) then
    return null;
  end if;

  v_entity := coalesce(
    (v_row ->> 'id')::uuid,
    (v_row ->> 'group_id')::uuid, -- group_permission
    (v_row ->> 'org_id')::uuid    -- org_theme
  );

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, jsonb_build_object('old', o.value, 'new', n.value))
    into v_changes
    from jsonb_each(to_jsonb(new)) n
    join jsonb_each(to_jsonb(old)) o on o.key = n.key
    where n.value is distinct from o.value
      and n.key <> 'updated_at';

    if v_changes is null then
      return null; -- nothing but updated_at changed
    end if;
  else
    v_changes := v_row;
  end if;

  -- Only record the user if they belong to this business (null for system changes).
  select p.id into v_user
  from public.profiles p
  where p.id = (select auth.uid()) and p.org_id = v_org;

  insert into public.audit_log (org_id, user_id, entity_type, entity_id, action, changes)
  values (v_org, v_user, tg_table_name, v_entity, lower(tg_op), v_changes);

  return null;
end;
$$;

revoke execute on function private.audit_row() from public, anon, authenticated;

create trigger audit_row after insert or update or delete on public.organization
  for each row execute function private.audit_row();
create trigger audit_row after insert or update or delete on public.org_theme
  for each row execute function private.audit_row();
create trigger audit_row after insert or update or delete on public.location
  for each row execute function private.audit_row();
create trigger audit_row after insert or update or delete on public.profiles
  for each row execute function private.audit_row();
create trigger audit_row after insert or update or delete on public.permission_group
  for each row execute function private.audit_row();
create trigger audit_row after insert or update or delete on public.group_permission
  for each row execute function private.audit_row();
create trigger audit_row after insert or update or delete on public.category
  for each row execute function private.audit_row();
create trigger audit_row after insert or update or delete on public.product
  for each row execute function private.audit_row();
