-- Daftr: table privileges and row-level security
--
-- Two layers, both enforced by the database:
--   1. Privileges say which columns the app may touch at all. Nobody can change
--      org_id, a business's plan, a member's role, stock levels or sales directly:
--      those columns are simply not granted.
--   2. RLS policies say which rows: only your own business's, and only with the
--      right permission.
--
-- Helper calls are wrapped in (select ...) so Postgres runs them once per query,
-- not once per row.

-- ---------------------------------------------------------------------------
-- 1. Privileges
-- ---------------------------------------------------------------------------

-- Signed-out visitors (anon) get nothing. Signed-in users can read every table
-- (RLS then filters the rows) and write only what is granted below.
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;

grant update (name, currency) on public.organization to authenticated;

grant update (primary_color, mode, logo_file_key, extra_settings) on public.org_theme to authenticated;

grant insert (org_id, name, address), update (name, address, archived_at), delete
  on public.location to authenticated;

grant update (group_id), delete on public.profiles to authenticated;

grant delete on public.org_invitation to authenticated; -- created through create_invitation()

grant insert (org_id, name, description), update (name, description), delete
  on public.permission_group to authenticated;

grant insert (group_id, permission_key), delete on public.group_permission to authenticated;

grant insert (org_id, name), update (name), delete on public.category to authenticated;

grant insert (org_id, category_id, sku, name, unit, reorder_level, cost_price, sell_price, expires_at),
      update (category_id, sku, name, unit, reorder_level, cost_price, sell_price, expires_at, archived_at),
      delete
  on public.product to authenticated;

-- product_stock, sale, sale_item, stock_movement and audit_log: read only.
-- They change through record_sale(), void_sale(), adjust_stock(), transfer_stock() and triggers.

-- ---------------------------------------------------------------------------
-- 2. Row-level security
-- ---------------------------------------------------------------------------

alter table public.organization enable row level security;
alter table public.org_theme enable row level security;
alter table public.location enable row level security;
alter table public.permission enable row level security;
alter table public.permission_group enable row level security;
alter table public.group_permission enable row level security;
alter table public.profiles enable row level security;
alter table public.org_invitation enable row level security;
alter table public.category enable row level security;
alter table public.product enable row level security;
alter table public.product_stock enable row level security;
alter table public.sale enable row level security;
alter table public.sale_item enable row level security;
alter table public.stock_movement enable row level security;
alter table public.audit_log enable row level security;

-- organization -------------------------------------------------------------

create policy "members see their business" on public.organization
  for select to authenticated
  using (id = (select private.current_org_id()));

create policy "settings.manage edits the business" on public.organization
  for update to authenticated
  using (id = (select private.current_org_id()) and (select private.has_permission('settings.manage')))
  with check (id = (select private.current_org_id()));

-- org_theme ----------------------------------------------------------------

create policy "members see the theme" on public.org_theme
  for select to authenticated
  using (org_id = (select private.current_org_id()));

create policy "settings.manage edits the theme" on public.org_theme
  for update to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('settings.manage')))
  with check (org_id = (select private.current_org_id()));

-- location -----------------------------------------------------------------

-- Everyone in the business sees locations (a cashier picks one when selling).
create policy "members see locations" on public.location
  for select to authenticated
  using (org_id = (select private.current_org_id()));

create policy "settings.manage adds locations" on public.location
  for insert to authenticated
  with check (org_id = (select private.current_org_id()) and (select private.has_permission('settings.manage')));

create policy "settings.manage edits locations" on public.location
  for update to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('settings.manage')))
  with check (org_id = (select private.current_org_id()));

create policy "settings.manage deletes locations" on public.location
  for delete to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('settings.manage')));

-- permission (the fixed list) ----------------------------------------------

create policy "everyone signed in sees the permission list" on public.permission
  for select to authenticated
  using (true);

-- permission_group ---------------------------------------------------------

create policy "members see groups" on public.permission_group
  for select to authenticated
  using (org_id = (select private.current_org_id()));

create policy "members.manage adds groups" on public.permission_group
  for insert to authenticated
  with check (org_id = (select private.current_org_id()) and (select private.has_permission('members.manage')));

create policy "members.manage edits groups" on public.permission_group
  for update to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('members.manage')))
  with check (org_id = (select private.current_org_id()));

create policy "members.manage deletes groups" on public.permission_group
  for delete to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('members.manage')));

-- group_permission ---------------------------------------------------------

create policy "members see group permissions" on public.group_permission
  for select to authenticated
  using (exists (
    select 1 from public.permission_group g
    where g.id = group_id and g.org_id = (select private.current_org_id())
  ));

create policy "members.manage grants permissions" on public.group_permission
  for insert to authenticated
  with check (
    (select private.has_permission('members.manage'))
    and exists (
      select 1 from public.permission_group g
      where g.id = group_id and g.org_id = (select private.current_org_id())
    )
  );

create policy "members.manage removes permissions" on public.group_permission
  for delete to authenticated
  using (
    (select private.has_permission('members.manage'))
    and exists (
      select 1 from public.permission_group g
      where g.id = group_id and g.org_id = (select private.current_org_id())
    )
  );

-- profiles -----------------------------------------------------------------

create policy "members see the people in their business" on public.profiles
  for select to authenticated
  using (org_id = (select private.current_org_id()));

-- Only group_id is granted for update, and never on the owner.
create policy "members.manage changes a member's group" on public.profiles
  for update to authenticated
  using (
    org_id = (select private.current_org_id())
    and role = 'member'
    and (select private.has_permission('members.manage'))
  )
  with check (org_id = (select private.current_org_id()) and role = 'member');

create policy "members.manage removes a member" on public.profiles
  for delete to authenticated
  using (
    org_id = (select private.current_org_id())
    and role = 'member'
    and id <> (select auth.uid())
    and (select private.has_permission('members.manage'))
  );

-- org_invitation -----------------------------------------------------------

create policy "members.manage sees invitations" on public.org_invitation
  for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('members.manage')));

create policy "members.manage cancels invitations" on public.org_invitation
  for delete to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('members.manage')));

-- category -----------------------------------------------------------------

create policy "product viewers see categories" on public.category
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and (
      (select private.has_permission('products.view'))
      or (select private.has_permission('sales.create'))
      or (select private.has_permission('stock.adjust'))
    )
  );

create policy "products.edit adds categories" on public.category
  for insert to authenticated
  with check (org_id = (select private.current_org_id()) and (select private.has_permission('products.edit')));

create policy "products.edit edits categories" on public.category
  for update to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('products.edit')))
  with check (org_id = (select private.current_org_id()));

create policy "products.edit deletes categories" on public.category
  for delete to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('products.edit')));

-- product ------------------------------------------------------------------

-- Cashiers (sales.create) and stock keepers (stock.adjust) need to see products too.
create policy "product viewers see products" on public.product
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and (
      (select private.has_permission('products.view'))
      or (select private.has_permission('sales.create'))
      or (select private.has_permission('stock.adjust'))
    )
  );

create policy "products.edit adds products" on public.product
  for insert to authenticated
  with check (org_id = (select private.current_org_id()) and (select private.has_permission('products.edit')));

-- Archiving additionally needs products.delete (checked by the guard_product_archive trigger).
create policy "products.edit edits products" on public.product
  for update to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('products.edit')))
  with check (org_id = (select private.current_org_id()));

create policy "products.delete deletes products" on public.product
  for delete to authenticated
  using (org_id = (select private.current_org_id()) and (select private.has_permission('products.delete')));

-- product_stock (read only) ------------------------------------------------

create policy "product viewers see stock levels" on public.product_stock
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and (
      (select private.has_permission('products.view'))
      or (select private.has_permission('sales.create'))
      or (select private.has_permission('stock.adjust'))
    )
  );

-- sale and sale_item (read only) -------------------------------------------

-- Reports and void rights see every sale; a cashier sees only their own.
create policy "sales are visible to reports, voiders and their cashier" on public.sale
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and (
      (select private.has_permission('reports.view'))
      or (select private.has_permission('sales.void'))
      or ((select private.has_permission('sales.create')) and user_id = (select auth.uid()))
    )
  );

-- An item is visible when its sale is (the sale's own policy applies inside the subquery).
create policy "sale items follow their sale" on public.sale_item
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and exists (select 1 from public.sale s where s.org_id = sale_item.org_id and s.id = sale_item.sale_id)
  );

-- stock_movement (read only) -----------------------------------------------

create policy "stock history is visible to viewers" on public.stock_movement
  for select to authenticated
  using (
    org_id = (select private.current_org_id())
    and (
      (select private.has_permission('reports.view'))
      or (select private.has_permission('stock.adjust'))
      or (select private.has_permission('products.view'))
    )
  );

-- audit_log (read only, owner only) ----------------------------------------

create policy "the owner sees the audit log" on public.audit_log
  for select to authenticated
  using (org_id = (select private.current_org_id()) and (select private.is_owner()));
