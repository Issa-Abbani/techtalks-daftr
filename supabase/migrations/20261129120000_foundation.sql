-- Daftr: foundation
-- Enums and the `private` schema that holds helper and trigger functions.
-- `private` is not exposed through the Supabase Data API, so nothing in it can be
-- called directly over HTTP.

create schema if not exists private;
revoke all on schema private from public;
-- RLS policies run as the signed-in user, so that role must be able to reach the
-- helper functions they call (private.current_org_id(), private.has_permission()).
grant usage on schema private to authenticated, service_role;

create type public.member_role as enum ('owner', 'member');
create type public.sale_status as enum ('completed', 'void');
create type public.movement_type as enum (
  'initial',    -- first count when a product is added
  'restock',    -- delivery from a supplier
  'sale',       -- written by record_sale()
  'sale_void',  -- written by void_sale(), puts stock back
  'adjustment', -- correction after a recount
  'waste',      -- broken, spoiled or expired
  'transfer'    -- moved between two locations
);
create type public.theme_mode as enum ('light', 'dark', 'system');
create type public.plan_tier as enum ('starter', 'business', 'plus');

-- Keeps updated_at current on every table that has it.
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
