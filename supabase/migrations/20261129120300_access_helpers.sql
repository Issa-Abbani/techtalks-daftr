-- Daftr: who is signed in, what they may do, and plan limits
--
-- These run as SECURITY DEFINER so they can read profiles and group_permission
-- without tripping over those tables' own RLS. Each one only ever answers about
-- the signed-in user (auth.uid()), and search_path is empty so nothing can be
-- hijacked by a same-named object in another schema.

-- The signed-in user's business, or null (not signed in, no profile, or business deleted).
create function private.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.org_id
  from public.profiles p
  join public.organization o on o.id = p.org_id
  where p.id = (select auth.uid())
    and o.deleted_at is null
$$;

create function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.organization o on o.id = p.org_id
    where p.id = (select auth.uid())
      and p.role = 'owner'
      and o.deleted_at is null
  )
$$;

-- True if the signed-in user may do `p_key`: the owner may do everything,
-- a member may do what their one group grants.
create function private.has_permission(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.organization o on o.id = p.org_id and o.deleted_at is null
    left join public.group_permission gp
      on gp.group_id = p.group_id and gp.permission_key = p_key
    where p.id = (select auth.uid())
      and (p.role = 'owner' or gp.permission_key is not null)
  )
$$;

-- For functions: stops with a clear error unless the user may do `p_key`, and
-- returns their business id so the caller never trusts an org_id from the client.
create function private.require_permission(p_key text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.current_org_id();
begin
  if v_org is null then
    raise exception 'You need to be signed in to a business to do this.'
      using errcode = '42501';
  end if;
  if not private.has_permission(p_key) then
    raise exception 'You do not have permission to do this (%).', p_key
      using errcode = '42501', hint = p_key;
  end if;
  return v_org;
end;
$$;

revoke execute on function private.current_org_id() from public, anon;
revoke execute on function private.is_owner() from public, anon;
revoke execute on function private.has_permission(text) from public, anon;
revoke execute on function private.require_permission(text) from public, anon;
grant execute on function private.current_org_id() to authenticated, service_role;
grant execute on function private.is_owner() to authenticated, service_role;
grant execute on function private.has_permission(text) to authenticated, service_role;
grant execute on function private.require_permission(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Plan limits
-- ---------------------------------------------------------------------------

-- How many of something a plan allows. Null means no limit.
-- Keep in step with the pricing section in frontend/locales/*.json.
create function private.plan_limit(p_plan public.plan_tier, p_resource text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_resource
    when 'products'  then case p_plan when 'starter' then 100 end
    when 'members'   then case p_plan when 'starter' then 1 when 'business' then 3 end
    when 'locations' then case p_plan when 'plus' then 3 else 1 end
  end
$$;

-- Trigger: refuses a new (or un-archived) product, location or member past the plan's limit.
-- Locks the organization row so two inserts at the same moment can't both squeeze in.
create function private.enforce_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resource text := tg_argv[0];
  v_plan public.plan_tier;
  v_limit integer;
  v_count integer;
begin
  select o.plan into v_plan from public.organization o where o.id = new.org_id for update;
  v_limit := private.plan_limit(v_plan, v_resource);
  if v_limit is null then
    return new;
  end if;

  if v_resource = 'products' then
    select count(*) into v_count from public.product
    where org_id = new.org_id and archived_at is null;
  elsif v_resource = 'locations' then
    select count(*) into v_count from public.location
    where org_id = new.org_id and archived_at is null;
  elsif v_resource = 'members' then
    select count(*) into v_count from public.profiles
    where org_id = new.org_id;
  end if;

  if v_count >= v_limit then
    raise exception 'Your % plan allows % %. Upgrade to add more.', v_plan, v_limit, v_resource
      using errcode = 'P0001', hint = 'plan_limit:' || v_resource;
  end if;
  return new;
end;
$$;

create trigger enforce_plan_limit before insert on public.product
  for each row execute function private.enforce_plan_limit('products');
create trigger enforce_plan_limit_unarchive before update of archived_at on public.product
  for each row when (old.archived_at is not null and new.archived_at is null)
  execute function private.enforce_plan_limit('products');

create trigger enforce_plan_limit before insert on public.location
  for each row execute function private.enforce_plan_limit('locations');
create trigger enforce_plan_limit_unarchive before update of archived_at on public.location
  for each row when (old.archived_at is not null and new.archived_at is null)
  execute function private.enforce_plan_limit('locations');

create trigger enforce_plan_limit before insert on public.profiles
  for each row execute function private.enforce_plan_limit('members');

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------

-- Archiving or restoring a product needs products.delete, not just products.edit.
-- Skipped when there is no signed-in user (server code using the service role).
create function private.guard_product_archive()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and new.archived_at is distinct from old.archived_at
     and not private.has_permission('products.delete') then
    raise exception 'You do not have permission to do this (products.delete).'
      using errcode = '42501', hint = 'products.delete';
  end if;
  return new;
end;
$$;

create trigger guard_product_archive before update of archived_at on public.product
  for each row execute function private.guard_product_archive();
