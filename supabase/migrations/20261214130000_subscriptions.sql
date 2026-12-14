-- Daftr: subscriptions with manual payments (Part 2)
--
-- Businesses pay outside the app (cash, OMT, Whish, bank transfer). A platform admin records each
-- payment in the God dashboard: the plan, how many months, the amount and how it was paid. That
-- sets the business's plan and the date it's paid until.
--
-- When the paid-until date passes, the business is on Starter again. This is worked out each time
-- it's needed (private.effective_plan), so nothing has to run on a schedule and nobody keeps a paid
-- plan for a day because a job didn't run. Nothing is deleted: a business over Starter's limits
-- keeps its products and people; it just can't add more until it pays again.
--
-- Spec: docs/superpowers/specs/2026-12-14-subscriptions-design.md

-- ---------------------------------------------------------------------------
-- Paid-until date and payments
-- ---------------------------------------------------------------------------

-- The last day the business's plan is paid for. Null: no end date (Starter, or a plan an admin
-- set by hand, e.g. free for a pilot shop).
alter table public.organization add column paid_until date;

create table public.subscription_payment (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  plan public.plan_tier not null check (plan <> 'starter'),
  months integer not null check (months between 1 and 24),
  amount numeric(14, 2) not null check (amount > 0 and amount < 1000000000),
  currency char(3) not null check (currency in ('USD', 'LBP')),
  method text not null check (method in ('cash', 'omt', 'whish', 'bank', 'other')),
  reference text check (char_length(reference) <= 100),   -- e.g. the OMT or Whish transfer number
  note text check (char_length(note) <= 500),
  paid_on date not null,                                  -- when the money was received
  period_start date not null,
  period_end date not null,                               -- the last day it pays for
  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references auth.users (id) on delete set null,
  void_reason text check (char_length(void_reason) <= 500),
  check (period_end >= period_start)
);

create index subscription_payment_org_idx on public.subscription_payment (org_id, created_at desc);

-- Only the backend (service role) reads and writes payments; owners see theirs through
-- public.my_payments().
alter table public.subscription_payment enable row level security;
revoke all on public.subscription_payment from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The plan a business has today
-- ---------------------------------------------------------------------------

-- The paid plan until the paid-until date has passed, then Starter.
create function private.effective_plan(p_plan public.plan_tier, p_paid_until date)
returns public.plan_tier
language sql
stable
set search_path = ''
as $$
  select case
    when p_plan <> 'starter' and p_paid_until is not null and p_paid_until < current_date then 'starter'::public.plan_tier
    else p_plan
  end
$$;

-- Plan limits use today's plan, so an expired business is held to Starter's limits.
create or replace function private.enforce_plan_limit()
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
  select private.effective_plan(o.plan, o.paid_until) into v_plan
  from public.organization o where o.id = new.org_id for update;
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

-- my_context(): "plan" is today's plan; "paidPlan" and "paidUntil" let the app remind the owner
-- before it ends and say so after.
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
      'plan', private.effective_plan(o.plan, o.paid_until),
      'paidPlan', o.plan,
      'paidUntil', o.paid_until,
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
-- Payments as JSON
-- ---------------------------------------------------------------------------

-- p_admin_view adds who recorded or voided it (the God dashboard only).
create function private.payment_json(p public.subscription_payment, p_admin_view boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'plan', p.plan,
    'months', p.months,
    'amount', p.amount,
    'currency', p.currency,
    'method', p.method,
    'reference', p.reference,
    'paidOn', p.paid_on,
    'periodStart', p.period_start,
    'periodEnd', p.period_end,
    'createdAt', p.created_at,
    'voided', p.voided_at is not null
  ) || case when p_admin_view then jsonb_build_object(
    'note', p.note,
    'recordedBy', (select u.email from auth.users u where u.id = p.recorded_by),
    'voidedAt', p.voided_at,
    'voidReason', p.void_reason
  ) else '{}'::jsonb end
$$;

-- The owner's payment history, newest first. Owner of an approved business only.
create function public.my_payments()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_owner() then
    raise exception 'Only the owner can see payments.' using errcode = '42501', hint = 'owner_only';
  end if;
  return coalesce((
    select jsonb_agg(private.payment_json(p, false) order by p.created_at desc)
    from public.subscription_payment p
    where p.org_id = private.current_org_id()
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- The God dashboard (service role only)
-- ---------------------------------------------------------------------------

-- Records a payment and moves the paid-until date.
-- Paying again for the same plan before it ends adds the months after the current end, so nobody
-- loses days by paying early. A different plan, or a plan that already ended, starts today.
create function public.admin_record_payment(
  p_org uuid,
  p_plan public.plan_tier,
  p_months integer,
  p_amount numeric,
  p_currency text,
  p_method text,
  p_reference text,
  p_note text,
  p_paid_on date,
  p_admin uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org public.organization;
  v_start date;
  v_end date;
  v_payment public.subscription_payment;
begin
  select * into v_org from public.organization where id = p_org and deleted_at is null for update;
  if not found then
    raise exception 'That business doesn''t exist.' using errcode = '22023', hint = 'business_not_found';
  end if;
  if v_org.status not in ('approved', 'suspended') then
    raise exception 'Approve the business before recording a payment.' using errcode = 'P0001', hint = 'status_conflict';
  end if;
  if p_plan = 'starter' then
    raise exception 'Starter is free: choose Business or Plus.' using errcode = '22023', hint = 'invalid_plan';
  end if;
  if p_paid_on > current_date then
    raise exception 'The payment date can''t be in the future.' using errcode = '22023', hint = 'invalid_date';
  end if;

  v_start := case
    when v_org.plan = p_plan and v_org.paid_until is not null and v_org.paid_until >= current_date
      then v_org.paid_until + 1
    else current_date
  end;
  v_end := (v_start + make_interval(months => p_months))::date - 1;

  insert into public.subscription_payment (
    org_id, plan, months, amount, currency, method, reference, note, paid_on,
    period_start, period_end, recorded_by
  ) values (
    p_org, p_plan, p_months, p_amount, p_currency, p_method,
    nullif(btrim(p_reference), ''), nullif(btrim(p_note), ''), p_paid_on,
    v_start, v_end, p_admin
  )
  returning * into v_payment;

  update public.organization set plan = p_plan, paid_until = v_end, updated_at = now() where id = p_org;
  return private.payment_json(v_payment, true);
end;
$$;

-- Voids a payment recorded by mistake. Only the latest one that still counts, so the dates stay
-- simple: the plan and paid-until date go back to what the payment before it gave (or Starter).
create function public.admin_void_payment(p_org uuid, p_payment uuid, p_reason text, p_admin uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_latest public.subscription_payment;
  v_previous public.subscription_payment;
begin
  perform 1 from public.organization where id = p_org and deleted_at is null for update;
  if not found then
    raise exception 'That business doesn''t exist.' using errcode = '22023', hint = 'business_not_found';
  end if;

  perform 1 from public.subscription_payment where id = p_payment and org_id = p_org;
  if not found then
    raise exception 'That payment doesn''t exist.' using errcode = '22023', hint = 'payment_not_found';
  end if;

  select * into v_latest from public.subscription_payment
  where org_id = p_org and voided_at is null
  order by created_at desc limit 1;
  if v_latest.id is distinct from p_payment then
    raise exception 'Only the latest payment can be voided.' using errcode = 'P0001', hint = 'status_conflict';
  end if;

  update public.subscription_payment
  set voided_at = now(), voided_by = p_admin, void_reason = nullif(btrim(p_reason), '')
  where id = p_payment
  returning * into v_latest;

  select * into v_previous from public.subscription_payment
  where org_id = p_org and voided_at is null
  order by created_at desc limit 1;

  update public.organization
  set plan = coalesce(v_previous.plan, 'starter'),
      paid_until = v_previous.period_end,
      updated_at = now()
  where id = p_org;
  return private.payment_json(v_latest, true);
end;
$$;

-- Sets the plan by hand, with no end date: for a free pilot, or to fix a mistake.
-- The next recorded payment sets a date again.
create function public.admin_set_plan(p_org uuid, p_plan public.plan_tier)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.organization set plan = p_plan, paid_until = null, updated_at = now()
  where id = p_org and deleted_at is null;
  if not found then
    raise exception 'That business doesn''t exist.' using errcode = '22023', hint = 'business_not_found';
  end if;
end;
$$;

-- The God dashboard's business row and details gain today's plan, the paid plan and its end date,
-- and the payments.
create or replace function private.admin_business_row(p_org uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id,
    'name', o.name,
    'plan', private.effective_plan(o.plan, o.paid_until),
    'paidPlan', o.plan,
    'paidUntil', o.paid_until,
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

create or replace function public.admin_business(p_org uuid)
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
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(private.payment_json(p, true) order by p.created_at desc)
      from public.subscription_payment p
      where p.org_id = o.id
    ), '[]'::jsonb)
  )
  from public.organization o
  where o.id = p_org and o.deleted_at is null
$$;

-- Approved businesses whose paid plan ends within p_days (or ended in the last 30 days),
-- soonest first: who to call about renewing.
create function public.admin_expiring(p_days integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(private.admin_business_row(o.id) order by o.paid_until, o.id), '[]'::jsonb)
  from public.organization o
  where o.deleted_at is null
    and o.status = 'approved'
    and o.plan <> 'starter'
    and o.paid_until is not null
    and o.paid_until between current_date - 30 and current_date + greatest(least(p_days, 60), 0)
$$;

revoke execute on function private.effective_plan(public.plan_tier, date) from public, anon;
revoke execute on function private.payment_json(public.subscription_payment, boolean) from public, anon, authenticated;
revoke execute on function public.admin_record_payment(uuid, public.plan_tier, integer, numeric, text, text, text, text, date, uuid) from public, anon, authenticated;
revoke execute on function public.admin_void_payment(uuid, uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.admin_set_plan(uuid, public.plan_tier) from public, anon, authenticated;
revoke execute on function public.admin_expiring(integer) from public, anon, authenticated;
revoke execute on function private.admin_business_row(uuid) from public, anon, authenticated;
revoke execute on function public.admin_business(uuid) from public, anon, authenticated;
revoke execute on function public.my_payments() from public, anon;
grant execute on function public.my_payments() to authenticated;
grant all on public.subscription_payment to service_role;
grant execute on function private.effective_plan(public.plan_tier, date) to authenticated, service_role;
grant execute on function private.payment_json(public.subscription_payment, boolean) to service_role;
grant execute on function public.admin_record_payment(uuid, public.plan_tier, integer, numeric, text, text, text, text, date, uuid) to service_role;
grant execute on function public.admin_void_payment(uuid, uuid, text, uuid) to service_role;
grant execute on function public.admin_set_plan(uuid, public.plan_tier) to service_role;
grant execute on function public.admin_expiring(integer) to service_role;
grant execute on function private.admin_business_row(uuid) to service_role;
grant execute on function public.admin_business(uuid) to service_role;
