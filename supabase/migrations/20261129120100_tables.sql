-- Daftr: tables, constraints and indexes
--
-- Tenancy rule: every row that belongs to a business carries org_id, and every
-- reference between two business rows is a two-column foreign key on
-- (org_id, id). The database therefore rejects a row that points at another
-- business's data, whatever the application does.
--
-- Emails are stored lowercased (checked by a constraint) instead of using citext,
-- so comparisons behave the same everywhere, including inside functions that run
-- with an empty search_path.
--
-- Foreign keys that must stop a delete use the default NO ACTION rather than
-- RESTRICT: NO ACTION is checked at the end of the statement, so deleting a whole
-- organization (which cascades to everything) still works.

-- ---------------------------------------------------------------------------
-- Businesses
-- ---------------------------------------------------------------------------

create table public.organization (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  currency char(3) not null default 'USD' check (currency in ('USD', 'LBP')),
  plan public.plan_tier not null default 'starter',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.org_theme (
  org_id uuid primary key references public.organization (id) on delete cascade,
  primary_color text check (primary_color ~ '^#[0-9a-fA-F]{6}$'), -- null = Ledger default
  mode public.theme_mode not null default 'system',
  logo_file_key text check (char_length(logo_file_key) <= 512),   -- Supabase Storage path
  extra_settings jsonb not null default '{}'::jsonb check (jsonb_typeof(extra_settings) = 'object'),
  updated_at timestamptz not null default now()
);

create table public.location (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  address text check (char_length(address) <= 300),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);

create unique index location_org_name_active_key
  on public.location (org_id, lower(btrim(name)))
  where archived_at is null;

-- ---------------------------------------------------------------------------
-- People and permissions
-- ---------------------------------------------------------------------------

-- The fixed list of permissions, seeded by a later migration. The same for every business.
create table public.permission (
  key text primary key check (key ~ '^[a-z]+\.[a-z]+$'),
  description text not null
);

create table public.permission_group (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text check (char_length(description) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);

create unique index permission_group_org_name_key
  on public.permission_group (org_id, lower(btrim(name)));

create table public.group_permission (
  group_id uuid not null references public.permission_group (id) on delete cascade,
  permission_key text not null references public.permission (key) on update cascade on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, permission_key)
);

create index group_permission_permission_key_idx on public.group_permission (permission_key);

-- One row per signed-in person. id is the Supabase Auth user id; the password lives in auth.users.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  org_id uuid not null references public.organization (id) on delete cascade,
  group_id uuid,
  email text not null unique check (email = lower(btrim(email)) and email like '%@%'),
  role public.member_role not null default 'member',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  -- The group must belong to the same business. Deleting a group that still has members fails.
  foreign key (org_id, group_id) references public.permission_group (org_id, id),
  -- The owner has every permission, so never a group.
  constraint profiles_owner_has_no_group check (role = 'member' or group_id is null)
);

create unique index profiles_one_owner_per_org on public.profiles (org_id) where role = 'owner';
create index profiles_group_id_idx on public.profiles (org_id, group_id) where group_id is not null;

create table public.org_invitation (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  group_id uuid not null,
  invited_by uuid,
  email text not null check (email = lower(btrim(email)) and email like '%@%'),
  token_hash text not null unique, -- sha256 of the token; the token itself is only ever in the email
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (org_id, group_id) references public.permission_group (org_id, id) on delete cascade,
  foreign key (org_id, invited_by) references public.profiles (org_id, id) on delete set null (invited_by)
);

-- At most one open invitation per email per business.
create unique index org_invitation_pending_email_key
  on public.org_invitation (org_id, email)
  where accepted_at is null;
create index org_invitation_group_idx on public.org_invitation (org_id, group_id);
create index org_invitation_invited_by_idx on public.org_invitation (org_id, invited_by) where invited_by is not null;

-- ---------------------------------------------------------------------------
-- Products and stock
-- ---------------------------------------------------------------------------

create table public.category (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id)
);

create unique index category_org_name_key on public.category (org_id, lower(btrim(name)));

create table public.product (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  category_id uuid,
  sku text check (sku is null or char_length(btrim(sku)) between 1 and 64),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  -- Used for "is this product name taken?" checks: case and extra spaces don't count.
  name_normalized text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  unit text not null default 'pcs' check (char_length(btrim(unit)) between 1 and 20),
  reorder_level numeric(12, 3) check (reorder_level >= 0),
  cost_price numeric(14, 2) not null default 0 check (cost_price >= 0),
  sell_price numeric(14, 2) not null default 0 check (sell_price >= 0),
  expires_at date,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, id),
  -- Deleting a category leaves its products without one.
  foreign key (org_id, category_id) references public.category (org_id, id) on delete set null (category_id)
);

-- Names and SKUs only have to be unique among products that are not archived.
create unique index product_org_sku_active_key
  on public.product (org_id, sku)
  where archived_at is null and sku is not null;
create unique index product_org_name_active_key
  on public.product (org_id, name_normalized)
  where archived_at is null;
create index product_category_idx on public.product (org_id, category_id) where category_id is not null;

-- How much of each product is at each location. Written only by the stock functions.
create table public.product_stock (
  org_id uuid not null references public.organization (id) on delete cascade,
  location_id uuid not null,
  product_id uuid not null,
  quantity_on_hand numeric(12, 3) not null default 0, -- may go below 0 if sales outrun the last count
  updated_at timestamptz not null default now(),
  primary key (location_id, product_id),
  foreign key (org_id, location_id) references public.location (org_id, id) on delete cascade,
  foreign key (org_id, product_id) references public.product (org_id, id) on delete cascade
);

create index product_stock_product_idx on public.product_stock (org_id, product_id);

-- ---------------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------------

create table public.sale (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  location_id uuid not null,
  user_id uuid, -- null only if the person who made the sale was later removed
  status public.sale_status not null default 'completed',
  total_amount numeric(14, 2) not null default 0 check (total_amount >= 0),
  sold_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text check (char_length(void_reason) <= 300),
  unique (org_id, id),
  foreign key (org_id, location_id) references public.location (org_id, id),
  foreign key (org_id, user_id) references public.profiles (org_id, id) on delete set null (user_id),
  foreign key (org_id, voided_by) references public.profiles (org_id, id) on delete set null (voided_by),
  constraint sale_void_fields check (
    (status = 'completed' and voided_at is null and voided_by is null and void_reason is null)
    or (status = 'void' and voided_at is not null)
  )
);

create index sale_org_sold_at_idx on public.sale (org_id, sold_at desc);
create index sale_location_idx on public.sale (org_id, location_id);
create index sale_user_idx on public.sale (org_id, user_id) where user_id is not null;
create index sale_voided_by_idx on public.sale (org_id, voided_by) where voided_by is not null;

create table public.sale_item (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  sale_id uuid not null,
  product_id uuid not null,
  quantity numeric(12, 3) not null check (quantity > 0),
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  unit_cost numeric(14, 2) not null check (unit_cost >= 0), -- cost when sold, for profit reports
  foreign key (org_id, sale_id) references public.sale (org_id, id) on delete cascade,
  -- A product that has been sold can't be deleted, only archived.
  foreign key (org_id, product_id) references public.product (org_id, id)
);

create index sale_item_sale_idx on public.sale_item (org_id, sale_id);
create index sale_item_product_idx on public.sale_item (org_id, product_id);

-- Every change to stock, ever. product_stock is the running total of these rows.
create table public.stock_movement (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  location_id uuid not null,
  product_id uuid not null,
  user_id uuid,
  sale_id uuid,
  type public.movement_type not null,
  quantity_delta numeric(12, 3) not null check (quantity_delta <> 0),
  reason text check (char_length(reason) <= 300),
  created_at timestamptz not null default now(),
  foreign key (org_id, location_id) references public.location (org_id, id),
  foreign key (org_id, product_id) references public.product (org_id, id) on delete cascade,
  foreign key (org_id, user_id) references public.profiles (org_id, id) on delete set null (user_id),
  foreign key (org_id, sale_id) references public.sale (org_id, id),
  -- Sale movements always point at their sale; nothing else does.
  constraint stock_movement_sale_link check ((type in ('sale', 'sale_void')) = (sale_id is not null))
);

create index stock_movement_product_idx on public.stock_movement (org_id, product_id, created_at desc);
create index stock_movement_org_created_idx on public.stock_movement (org_id, created_at desc);
create index stock_movement_location_idx on public.stock_movement (org_id, location_id);
create index stock_movement_sale_idx on public.stock_movement (org_id, sale_id) where sale_id is not null;
create index stock_movement_user_idx on public.stock_movement (org_id, user_id) where user_id is not null;

-- ---------------------------------------------------------------------------
-- Audit log (append-only, written by triggers)
-- ---------------------------------------------------------------------------

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  user_id uuid, -- null for changes made by the system
  entity_type text not null,
  entity_id uuid not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  changes jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (org_id, user_id) references public.profiles (org_id, id) on delete set null (user_id)
);

create index audit_log_org_created_idx on public.audit_log (org_id, created_at desc);
create index audit_log_entity_idx on public.audit_log (org_id, entity_type, entity_id);
create index audit_log_user_idx on public.audit_log (org_id, user_id) where user_id is not null;

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------

create trigger set_updated_at before update on public.organization
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.org_theme
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.location
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.permission_group
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.category
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.product
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.product_stock
  for each row execute function private.set_updated_at();
