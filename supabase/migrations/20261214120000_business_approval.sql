-- Daftr: business approval (Part 1). Design: docs/superpowers/specs/2026-12-14-business-approval-design.md
--
-- A new business starts as 'applying'. Its owner sends an application; a platform admin
-- approves or declines it, and can later suspend and un-suspend the business.
--
-- The block is enforced here, not only in the app: the helpers every row level security
-- policy and every business function goes through (current_org_id, is_owner, has_permission)
-- now answer "no business" for a business that isn't approved. So a business that isn't
-- approved can't read or change anything, whichever way it calls the API.
-- my_context(), my_application() and submit_application() use member_org_id(), which
-- ignores the status, so people can still see where they stand and apply.

-- ---------------------------------------------------------------------------
-- Types and columns
-- ---------------------------------------------------------------------------

create type public.business_status as enum ('applying', 'pending', 'approved', 'declined', 'suspended');
create type public.business_type as enum ('cafe', 'grocery', 'pharmacy', 'bakery', 'clothing', 'other');
create type public.employee_range as enum ('1', '2-5', '6-20', '20+');

-- Every business that exists today is approved, so nothing that works now stops working.
-- New businesses start as 'applying'.
alter table public.organization
  add column status public.business_status not null default 'approved',
  add column suspended_reason text check (char_length(suspended_reason) <= 500),
  add column suspended_at timestamptz,
  add column suspended_by uuid references auth.users (id) on delete set null;
alter table public.organization alter column status set default 'applying';

create index organization_status_idx on public.organization (status, created_at);

-- One row per application sent, so earlier attempts and their reasons stay visible.
create table public.business_application (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  submitted_by uuid references auth.users (id) on delete set null,
  submitted_at timestamptz not null default now(),
  owner_name text not null check (char_length(btrim(owner_name)) between 1 and 120),
  phone text not null check (phone ~ '^\+[0-9]{6,15}$'),
  business_type public.business_type not null,
  city text not null check (char_length(btrim(city)) between 1 and 200),
  employees public.employee_range,
  notes text check (char_length(notes) <= 1000),
  decision text check (decision in ('approved', 'declined')),
  decision_reason text check (char_length(decision_reason) <= 500),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  check ((decision is null) = (decided_at is null))
);

-- At most one application waiting for a decision per business.
create unique index business_application_one_open on public.business_application (org_id) where decision is null;
create index business_application_org_idx on public.business_application (org_id, submitted_at desc);

-- People who can open the God dashboard. Only the backend's secret key reads or writes it:
-- row level security is on and there are no policies.
create table public.platform_admin (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.business_application enable row level security;
alter table public.platform_admin enable row level security;
revoke all on public.business_application from anon, authenticated;
revoke all on public.platform_admin from anon, authenticated;
grant all on public.business_application to service_role;
grant all on public.platform_admin to service_role;

-- ---------------------------------------------------------------------------
-- Access helpers: only approved businesses count
-- ---------------------------------------------------------------------------

-- The signed-in user's business whatever its status (null when signed out or deleted).
-- Only for the functions that let people see their status and apply.
create function private.member_org_id()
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

create or replace function private.current_org_id()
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
    and o.status = 'approved'
$$;

create or replace function private.is_owner()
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
      and o.status = 'approved'
  )
$$;

create or replace function private.has_permission(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.organization o on o.id = p.org_id and o.deleted_at is null and o.status = 'approved'
    left join public.group_permission gp
      on gp.group_id = p.group_id and gp.permission_key = p_key
    where p.id = (select auth.uid())
      and (p.role = 'owner' or gp.permission_key is not null)
  )
$$;

revoke execute on function private.member_org_id() from public, anon;
grant execute on function private.member_org_id() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- my_context(): now also says the business's status
-- ---------------------------------------------------------------------------

create or replace function public.my_context()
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
      'createdAt', o.created_at,
      'status', o.status,
      'suspendedReason', o.suspended_reason
    ),
    'profile', jsonb_build_object(
      'id', p.id,
      'email', p.email,
      'role', p.role,
      'roleId', p.group_id,
      'roleName', g.name
    ),
    -- No permissions until the business is approved: the app shows nothing it can't use.
    'permissions', case
      when o.status <> 'approved' then '[]'::jsonb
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

-- ---------------------------------------------------------------------------
-- The owner's side: see the application, send it
-- ---------------------------------------------------------------------------

-- One application as JSON (the shape the API returns).
create function private.application_json(a public.business_application)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id,
    'submittedAt', a.submitted_at,
    'ownerName', a.owner_name,
    'phone', a.phone,
    'businessType', a.business_type,
    'city', a.city,
    'employees', a.employees,
    'notes', a.notes,
    'decision', a.decision,
    'decisionReason', a.decision_reason,
    'decidedAt', a.decided_at
  )
$$;

-- { status, suspendedReason, isOwner, application }: application is the latest one, and only
-- the owner sees it (it holds their phone number). Null when not signed in to a business.
create function public.my_application()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'status', o.status,
    'suspendedReason', o.suspended_reason,
    'isOwner', p.role = 'owner',
    'application', case when p.role = 'owner' then (
      select private.application_json(a)
      from public.business_application a
      where a.org_id = o.id
      order by a.submitted_at desc
      limit 1
    ) end
  )
  from public.profiles p
  join public.organization o on o.id = p.org_id and o.deleted_at is null
  where p.id = (select auth.uid())
$$;

-- Sends an application. Only the owner, and only while the business is 'applying' or 'declined';
-- the business becomes 'pending'. Returns the new application's id.
create function public.submit_application(
  p_owner_name text,
  p_phone text,
  p_business_type public.business_type,
  p_city text,
  p_employees public.employee_range,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.member_org_id();
  v_status public.business_status;
  v_id uuid;
begin
  if v_org is null then
    raise exception 'You need to be signed in to a business to do this.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'owner') then
    raise exception 'Only the business owner can send the application.'
      using errcode = '42501', hint = 'owner_only';
  end if;

  -- Locked, so two submissions at once can't both go through.
  select status into v_status from public.organization where id = v_org for update;
  if v_status not in ('applying', 'declined') then
    raise exception 'This business can''t send an application now (it is %).', v_status
      using errcode = 'P0001', hint = 'status_conflict';
  end if;

  insert into public.business_application (org_id, submitted_by, owner_name, phone, business_type, city, employees, notes)
  values (
    v_org,
    (select auth.uid()),
    btrim(p_owner_name),
    p_phone,
    p_business_type,
    btrim(p_city),
    p_employees,
    nullif(btrim(p_notes), '')
  )
  returning id into v_id;

  update public.organization set status = 'pending' where id = v_org;
  return v_id;
end;
$$;

revoke execute on function private.application_json(public.business_application) from public, anon;
grant execute on function private.application_json(public.business_application) to authenticated, service_role;
revoke execute on function public.my_application() from public, anon;
grant execute on function public.my_application() to authenticated;
revoke execute on function public.submit_application(text, text, public.business_type, text, public.employee_range, text) from public, anon;
grant execute on function public.submit_application(text, text, public.business_type, text, public.employee_range, text) to authenticated;

-- ---------------------------------------------------------------------------
-- The God dashboard: only the backend's secret key may call these
-- (the backend checks the caller is a platform admin first)
-- ---------------------------------------------------------------------------

-- Moves a business to a new status. p_action: approve, decline, suspend or unsuspend.
-- p_admin is who decided (recorded, not checked: the backend has already checked).
-- Returns the new status. Any other move is refused with status_conflict.
create function public.admin_set_status(p_org uuid, p_action text, p_reason text, p_admin uuid)
returns public.business_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.business_status;
  v_reason text := nullif(btrim(p_reason), '');
  v_next public.business_status;
begin
  select status into v_status from public.organization where id = p_org and deleted_at is null for update;
  if not found then
    raise exception 'That business doesn''t exist.' using errcode = '22023', hint = 'business_not_found';
  end if;

  v_next := case
    when p_action = 'approve' and v_status = 'pending' then 'approved'
    when p_action = 'decline' and v_status = 'pending' then 'declined'
    when p_action = 'suspend' and v_status = 'approved' then 'suspended'
    when p_action = 'unsuspend' and v_status = 'suspended' then 'approved'
  end::public.business_status;
  if v_next is null then
    raise exception 'You can''t % a business that is %.', p_action, v_status
      using errcode = 'P0001', hint = 'status_conflict';
  end if;

  if p_action in ('approve', 'decline') then
    update public.business_application
    set decision = case when p_action = 'approve' then 'approved' else 'declined' end,
        decision_reason = case when p_action = 'decline' then v_reason end,
        decided_by = p_admin,
        decided_at = now()
    where org_id = p_org and decision is null;
  end if;

  update public.organization
  set status = v_next,
      suspended_reason = case when v_next = 'suspended' then v_reason end,
      suspended_at = case when v_next = 'suspended' then now() end,
      suspended_by = case when v_next = 'suspended' then p_admin end
  where id = p_org;

  return v_next;
end;
$$;

-- One business as JSON for the God dashboard list.
create function private.admin_business_row(p_org uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id,
    'name', o.name,
    'plan', o.plan,
    'status', o.status,
    'createdAt', o.created_at,
    'suspendedReason', o.suspended_reason,
    'suspendedAt', o.suspended_at,
    'ownerEmail', (select p.email from public.profiles p where p.org_id = o.id and p.role = 'owner' limit 1),
    'application', (
      select private.application_json(a)
      from public.business_application a
      where a.org_id = o.id
      order by a.submitted_at desc
      limit 1
    )
  )
  from public.organization o
  where o.id = p_org
$$;

-- One page of businesses with one status, plus how many have each status.
-- Pending (and applying) are oldest first, so the longest wait is on top; the rest newest first.
-- p_search matches the business name, owner's name, phone or owner's email.
create function public.admin_list_businesses(
  p_status public.business_status,
  p_search text,
  p_page integer,
  p_page_size integer
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with matches as (
    select o.id, o.created_at,
      (select max(a.submitted_at) from public.business_application a where a.org_id = o.id) as applied_at
    from public.organization o
    where o.deleted_at is null
      and o.status = p_status
      and (
        coalesce(btrim(p_search), '') = ''
        or private.search_text(o.name) like '%' || private.search_text(p_search) || '%'
        or exists (
          select 1 from public.profiles p
          where p.org_id = o.id and p.role = 'owner' and p.email ilike '%' || btrim(p_search) || '%'
        )
        or exists (
          select 1 from public.business_application a
          where a.org_id = o.id
            and (
              private.search_text(a.owner_name) like '%' || private.search_text(p_search) || '%'
              or (regexp_replace(p_search, '[^0-9]', '', 'g') <> ''
                  and a.phone like '%' || regexp_replace(p_search, '[^0-9]', '', 'g') || '%')
            )
        )
      )
  ),
  page as (
    select m.id
    from matches m
    order by
      case when p_status in ('pending', 'applying') then coalesce(m.applied_at, m.created_at) end asc,
      coalesce(m.applied_at, m.created_at) desc,
      m.id
    limit greatest(least(p_page_size, 100), 1)
    offset (greatest(p_page, 1) - 1) * greatest(least(p_page_size, 100), 1)
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(private.admin_business_row(pg.id)) from page pg), '[]'::jsonb),
    'total', (select count(*) from matches),
    'counts', (
      select jsonb_object_agg(s, (select count(*) from public.organization o where o.deleted_at is null and o.status = s))
      from unnest(enum_range(null::public.business_status)) s
    )
  )
$$;

-- Everything about one business: details, members, owner's sign-up date and every application.
-- Null when it doesn't exist.
create function public.admin_business(p_org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.admin_business_row(o.id) || jsonb_build_object(
    'memberCount', (select count(*) from public.profiles p where p.org_id = o.id),
    'ownerSignedUpAt', (
      select u.created_at from public.profiles p join auth.users u on u.id = p.id
      where p.org_id = o.id and p.role = 'owner' limit 1
    ),
    'applications', coalesce((
      select jsonb_agg(private.application_json(a) order by a.submitted_at desc)
      from public.business_application a
      where a.org_id = o.id
    ), '[]'::jsonb)
  )
  from public.organization o
  where o.id = p_org and o.deleted_at is null
$$;

revoke execute on function public.admin_set_status(uuid, text, text, uuid) from public, anon, authenticated;
revoke execute on function private.admin_business_row(uuid) from public, anon, authenticated;
revoke execute on function public.admin_list_businesses(public.business_status, text, integer, integer) from public, anon, authenticated;
revoke execute on function public.admin_business(uuid) from public, anon, authenticated;
grant execute on function public.admin_set_status(uuid, text, text, uuid) to service_role;
grant execute on function private.admin_business_row(uuid) to service_role;
grant execute on function public.admin_list_businesses(public.business_status, text, integer, integer) to service_role;
grant execute on function public.admin_business(uuid) to service_role;
