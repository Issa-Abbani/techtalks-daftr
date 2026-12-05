-- Daftr: sign-up and invitations
--
-- Sign-up (supabase.auth.signUp) creates a row in auth.users. The trigger below
-- then does one of two things, based on the metadata the frontend sends in
-- options.data:
--
--   { organization_name: "Buzzy Beans", currency?: "USD" | "LBP" }
--       A new business: organization, theme, a first location and the owner's profile.
--
--   { invite_token: "<token from the invitation email>" }
--       Joins an existing business as a member, in the group chosen by whoever invited them.
--
-- If anything is wrong (no business name, bad or expired invitation) the trigger
-- raises and Supabase rejects the sign-up, so there is never a user without a business.

-- "Buzzy Beans!" -> "buzzy-beans". Arabic names have no Latin letters, so they become "shop".
create function private.slugify(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    nullif(btrim(regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9]+', '-', 'g'), '-'), ''),
    'shop'
  )
$$;

create function private.hash_token(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

-- Turns an invitation into a member profile. Called from the sign-up trigger only.
create function private.accept_invitation(p_user_id uuid, p_email text, p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invitation public.org_invitation%rowtype;
begin
  select * into v_invitation
  from public.org_invitation
  where token_hash = private.hash_token(p_token)
    and accepted_at is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'This invitation is invalid or has expired. Ask for a new one.'
      using errcode = '22023', hint = 'invitation_invalid';
  end if;

  if v_invitation.email <> lower(btrim(p_email)) then
    raise exception 'This invitation was sent to a different email address.'
      using errcode = '22023', hint = 'invitation_email_mismatch';
  end if;

  insert into public.profiles (id, org_id, group_id, email, role)
  values (p_user_id, v_invitation.org_id, v_invitation.group_id, lower(btrim(p_email)), 'member');

  update public.org_invitation set accepted_at = now() where id = v_invitation.id;
end;
$$;

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_invite_token text := nullif(btrim(v_meta ->> 'invite_token'), '');
  v_name text := nullif(btrim(v_meta ->> 'organization_name'), '');
  v_currency text := upper(coalesce(nullif(btrim(v_meta ->> 'currency'), ''), 'USD'));
  v_org_id uuid := gen_random_uuid();
begin
  if new.email is null then
    raise exception 'An email address is required to sign up.' using errcode = '22023';
  end if;

  if v_invite_token is not null then
    perform private.accept_invitation(new.id, new.email, v_invite_token);
    return new;
  end if;

  if v_name is null then
    raise exception 'Enter your business name.'
      using errcode = '22023', hint = 'organization_name_required';
  end if;

  insert into public.organization (id, name, slug, currency)
  values (
    v_org_id,
    v_name,
    private.slugify(v_name) || '-' || left(replace(v_org_id::text, '-', ''), 8),
    v_currency
  );
  insert into public.org_theme (org_id) values (v_org_id);
  -- Every business starts with one location, named after the business; the owner can rename it.
  insert into public.location (org_id, name) values (v_org_id, v_name);
  insert into public.profiles (id, org_id, email, role)
  values (new.id, v_org_id, lower(btrim(new.email)), 'owner');

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Keeps profiles.email in step when someone changes their login email.
create function private.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = lower(btrim(new.email)) where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email and new.email is not null)
  execute function private.sync_profile_email();

revoke execute on function private.accept_invitation(uuid, text, text) from public, anon, authenticated;
revoke execute on function private.handle_new_user() from public, anon, authenticated;
revoke execute on function private.sync_profile_email() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- create_invitation: called by the app with supabase.rpc('create_invitation', ...)
-- ---------------------------------------------------------------------------

-- Returns the raw token. The caller (our backend) puts it in the invitation email
-- link; only its hash is stored, so a database leak doesn't leak working invitations.
-- Inviting the same email again replaces the older invitation.
create function public.create_invitation(p_email text, p_group_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_permission('members.manage');
  v_email text := lower(btrim(p_email));
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_plan public.plan_tier;
  v_limit integer;
  v_used integer;
begin
  if v_email is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Check the email. It should look like name@example.com.'
      using errcode = '22023', hint = 'email_invalid';
  end if;

  if not exists (select 1 from public.permission_group g where g.id = p_group_id and g.org_id = v_org) then
    raise exception 'That group does not exist.' using errcode = '22023', hint = 'group_not_found';
  end if;

  if exists (select 1 from public.profiles p where p.email = v_email) then
    raise exception 'This email already has a Daftr account.'
      using errcode = '22023', hint = 'email_taken';
  end if;

  -- Members plus open invitations (other than this email's) must fit the plan.
  select o.plan into v_plan from public.organization o where o.id = v_org for update;
  v_limit := private.plan_limit(v_plan, 'members');
  if v_limit is not null then
    select
      (select count(*) from public.profiles p where p.org_id = v_org)
      + (select count(*) from public.org_invitation i
         where i.org_id = v_org and i.accepted_at is null and i.expires_at > now() and i.email <> v_email)
    into v_used;
    if v_used >= v_limit then
      raise exception 'Your % plan allows % members. Upgrade to add more.', v_plan, v_limit
        using errcode = 'P0001', hint = 'plan_limit:members';
    end if;
  end if;

  delete from public.org_invitation i
  where i.org_id = v_org and i.email = v_email and i.accepted_at is null;

  insert into public.org_invitation (org_id, group_id, invited_by, email, token_hash)
  values (v_org, p_group_id, (select auth.uid()), v_email, private.hash_token(v_token));

  return v_token;
end;
$$;

revoke execute on function public.create_invitation(text, uuid) from public, anon;
grant execute on function public.create_invitation(text, uuid) to authenticated;
