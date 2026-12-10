-- Daftr: what the inventory API needs, and cost prices private to the owner
--
--   1. Cost prices: only the owner sees or sets what products cost.
--      product.cost_price and sale_item.unit_cost are no longer readable by the
--      app's users at all (column privileges). The owner reads them through
--      private.product_cost() and private.sale_item_cost(), which return null for
--      everyone else, and sets them through save_product().
--   2. save_product(): adds or updates a product in one transaction, together
--      with a new category if the form named one, and the shelf quantity.
--   3. product_overview: one row per active product with everything the Products
--      screen shows, plus columns to sort and search by. product_page_of() finds
--      the page a product is on.
--   4. next_barcode(): one of the shop's own EAN-13 barcodes (2, then 11 digits,
--      then the check digit, like frontend/lib/barcode.ts), never handed out before.
--   5. sale_overview: unitCost now comes from sale_item_cost(), so only the owner sees it.

-- ---------------------------------------------------------------------------
-- 1. Cost prices
-- ---------------------------------------------------------------------------

-- Revoking a table-wide privilege also drops its column grants, so each is
-- granted again column by column, without the cost.
revoke select, insert, update on public.product from authenticated;
grant select (id, org_id, category_id, sku, name, name_normalized, unit, reorder_level,
              sell_price, expires_at, archived_at, created_at, updated_at)
  on public.product to authenticated;
grant insert (org_id, category_id, sku, name, unit, reorder_level, sell_price, expires_at),
      update (category_id, sku, name, unit, reorder_level, sell_price, expires_at, archived_at)
  on public.product to authenticated;

revoke select on public.sale_item from authenticated;
grant select (id, org_id, sale_id, product_id, quantity, unit_price) on public.sale_item to authenticated;

-- What a product costs the shop: the owner gets the number, everyone else null.
create function private.product_cost(p_product_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select p.cost_price
  from public.product p
  where p.id = p_product_id
    and p.org_id = private.current_org_id()
    and private.is_owner()
$$;

-- What one unit of a sale line cost the shop when it was sold: owner only, as above.
create function private.sale_item_cost(p_sale_item_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select si.unit_cost
  from public.sale_item si
  where si.id = p_sale_item_id
    and si.org_id = private.current_org_id()
    and private.is_owner()
$$;

revoke execute on function private.product_cost(uuid) from public, anon;
revoke execute on function private.sale_item_cost(uuid) from public, anon;
grant execute on function private.product_cost(uuid) to authenticated, service_role;
grant execute on function private.sale_item_cost(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. save_product
-- ---------------------------------------------------------------------------

-- Adds a product (p_product_id null) or updates one, all or nothing.
--   Category:  p_category_id, or p_new_category_name to use the category with that
--              name (ignoring case and accents) or create it.
--   Cost:      owner only. Null keeps the current cost (0 for a new product).
--   Quantity:  the amount on the shelf at p_location_id (default: the business's
--              only location). A difference is recorded as a stock movement
--              ('initial' for a new product, 'adjustment' after), which needs
--              stock.adjust. Null leaves stock alone.
-- Returns { "productId": ..., "newCategory": { "id", "name" } | null }.
-- A taken name or barcode raises 23505 with hint name_taken or sku_taken.
create function public.save_product(
  p_product_id uuid,
  p_name text,
  p_sku text,
  p_category_id uuid,
  p_new_category_name text,
  p_unit text,
  p_reorder_level numeric,
  p_sell_price numeric,
  p_cost_price numeric,
  p_quantity numeric,
  p_expires_at date,
  p_location_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_permission('products.edit');
  v_product uuid := p_product_id;
  v_category uuid := p_category_id;
  v_new_category jsonb;
  v_constraint text;
  v_location uuid := p_location_id;
  v_locations integer;
  v_current numeric(12, 3);
  v_delta numeric(12, 3);
begin
  if p_cost_price is not null and not private.is_owner() then
    raise exception 'Only the owner can see or set what products cost.'
      using errcode = '42501', hint = 'cost_owner_only';
  end if;
  if p_quantity is not null and p_quantity < 0 then
    raise exception 'The quantity can''t be negative.' using errcode = '22023', hint = 'quantity_invalid';
  end if;

  -- Category: an existing one, or one named in the form.
  if nullif(btrim(p_new_category_name), '') is not null then
    select c.id into v_category
    from public.category c
    where c.org_id = v_org and private.search_text(c.name) = private.search_text(p_new_category_name)
    limit 1;

    if v_category is null then
      insert into public.category (org_id, name)
      values (v_org, btrim(p_new_category_name))
      returning id, jsonb_build_object('id', id, 'name', name) into v_category, v_new_category;
    end if;
  elsif v_category is not null
    and not exists (select 1 from public.category c where c.id = v_category and c.org_id = v_org) then
    raise exception 'That category does not exist.' using errcode = '22023', hint = 'category_not_found';
  end if;

  -- The product.
  begin
    if v_product is null then
      insert into public.product (org_id, category_id, sku, name, unit, reorder_level, cost_price, sell_price, expires_at)
      values (v_org, v_category, nullif(btrim(p_sku), ''), btrim(p_name), p_unit, p_reorder_level,
              coalesce(p_cost_price, 0), p_sell_price, p_expires_at)
      returning id into v_product;
    else
      update public.product
      set category_id = v_category,
          sku = nullif(btrim(p_sku), ''),
          name = btrim(p_name),
          unit = p_unit,
          reorder_level = p_reorder_level,
          cost_price = coalesce(p_cost_price, cost_price),
          sell_price = p_sell_price,
          expires_at = p_expires_at
      where id = v_product and org_id = v_org and archived_at is null;

      if not found then
        raise exception 'That product does not exist.' using errcode = '22023', hint = 'product_not_found';
      end if;
    end if;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'product_org_name_active_key' then
      raise exception 'Another product already has this name.' using errcode = '23505', hint = 'name_taken';
    elsif v_constraint = 'product_org_sku_active_key' then
      raise exception 'Another product already has this barcode.' using errcode = '23505', hint = 'sku_taken';
    end if;
    raise;
  end;

  -- The shelf quantity.
  if p_quantity is not null then
    if v_location is null then
      select (array_agg(l.id))[1], count(*) into v_location, v_locations
      from public.location l
      where l.org_id = v_org and l.archived_at is null;

      if v_locations = 0 then
        raise exception 'Add a location first.' using errcode = '22023', hint = 'location_required';
      elsif v_locations > 1 then
        raise exception 'Choose the location this quantity is for.' using errcode = '22023', hint = 'location_required';
      end if;
    else
      perform private.require_active_location(v_org, v_location);
    end if;

    select coalesce(sum(ps.quantity_on_hand), 0) into v_current
    from public.product_stock ps
    where ps.org_id = v_org and ps.product_id = v_product and ps.location_id = v_location;

    v_delta := p_quantity::numeric(12, 3) - v_current;
    if v_delta <> 0 then
      perform private.require_permission('stock.adjust');
      perform private.apply_stock_movement(
        v_org, v_location, v_product, (select auth.uid()), null,
        case when p_product_id is null then 'initial'::public.movement_type else 'adjustment'::public.movement_type end,
        v_delta, null
      );
    end if;
  end if;

  return jsonb_build_object('productId', v_product, 'newCategory', v_new_category);
end;
$$;

revoke execute on function public.save_product(uuid, text, text, uuid, text, text, numeric, numeric, numeric, numeric, date, uuid) from public, anon;
grant execute on function public.save_product(uuid, text, text, uuid, text, text, numeric, numeric, numeric, numeric, date, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Reading products
-- ---------------------------------------------------------------------------

create view public.product_overview
with (security_invoker = true)
as
select
  p.id,
  p.org_id,
  p.name,
  p.sku,
  p.category_id,
  p.unit,
  p.reorder_level,
  p.sell_price,
  p.expires_at,
  p.created_at,
  p.updated_at,
  -- All locations together.
  coalesce(
    (select sum(ps.quantity_on_hand) from public.product_stock ps where ps.org_id = p.org_id and ps.product_id = p.id),
    0
  ) as quantity,
  private.product_cost(p.id) as unit_cost,
  -- Sorting and searching ignore case, accents and Arabic hamza, like the frontend.
  private.search_text(p.name) as sort_key,
  private.search_text(p.name || ' ' || coalesce(p.sku, '')) as search_text
from public.product p
where p.archived_at is null;

revoke all on public.product_overview from public, anon, authenticated;
grant select on public.product_overview to authenticated;

-- The page (1-based) a product is on, listed by name, for a search and category,
-- or null if they leave it out. Same order as the API: sort_key, then id.
create function public.product_page_of(
  p_product_id uuid,
  p_search text default null,
  p_category_id uuid default null,
  p_page_size integer default 10
)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select ((m.rn - 1) / greatest(p_page_size, 1) + 1)::integer
  from (
    select o.id, row_number() over (order by o.sort_key, o.id) as rn
    from public.product_overview o
    where (p_category_id is null or o.category_id = p_category_id)
      and (private.search_text(p_search) = '' or strpos(o.search_text, private.search_text(p_search)) > 0)
  ) m
  where m.id = p_product_id
$$;

revoke execute on function public.product_page_of(uuid, text, uuid, integer) from public, anon;
grant execute on function public.product_page_of(uuid, text, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The shop's own barcodes
-- ---------------------------------------------------------------------------

-- The last of the shop's own barcode numbers handed out, per business.
-- Only next_barcode() touches it.
create table public.barcode_counter (
  org_id uuid primary key references public.organization (id) on delete cascade,
  last_number bigint not null default 0 check (last_number between 0 and 99999999999)
);

alter table public.barcode_counter enable row level security;
revoke all on public.barcode_counter from public, anon, authenticated;

create function public.next_barcode()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_permission('products.edit');
  v_used bigint;
  v_number bigint;
  v_first12 text;
  v_sum integer := 0;
begin
  -- Carry on past any of the shop's own codes already on a product (typed in by hand, say).
  select coalesce(max(substr(p.sku, 2, 11)::bigint), 0) into v_used
  from public.product p
  where p.org_id = v_org and p.sku ~ '^2[0-9]{12}$';

  insert into public.barcode_counter as c (org_id, last_number)
  values (v_org, v_used + 1)
  on conflict (org_id) do update set last_number = greatest(c.last_number, v_used) + 1
  returning c.last_number into v_number;

  v_first12 := '2' || lpad(v_number::text, 11, '0');
  -- EAN-13 check digit: digits weighted 1, 3, 1, 3, ... from the left.
  for i in 1..12 loop
    v_sum := v_sum + substr(v_first12, i, 1)::integer * (case when i % 2 = 1 then 1 else 3 end);
  end loop;

  return v_first12 || ((10 - v_sum % 10) % 10)::text;
end;
$$;

revoke execute on function public.next_barcode() from public, anon;
grant execute on function public.next_barcode() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. sale_overview without cost prices for non-owners
-- ---------------------------------------------------------------------------

create or replace view public.sale_overview
with (security_invoker = true)
as
select
  s.id,
  s.org_id,
  s.status,
  s.sold_at,
  s.user_id,
  private.shop_day(s.sold_at) as sold_on,
  coalesce(items.search_text, '') as search_text,
  jsonb_build_object(
    'id', s.id,
    'status', s.status,
    'soldAt', s.sold_at,
    'total', s.total_amount,
    'items', coalesce(items.list, '[]'::jsonb),
    'location', jsonb_build_object('id', s.location_id, 'name', l.name),
    'soldBy', case when s.user_id is not null then jsonb_build_object('id', s.user_id, 'email', seller.email) end,
    'voidedAt', s.voided_at,
    'voidedBy', case when s.voided_by is not null then jsonb_build_object('id', s.voided_by, 'email', voider.email) end,
    'voidReason', s.void_reason,
    'replacesSaleId', s.replaces_sale_id,
    'replacedBySaleId', (select r.id from public.sale r where r.replaces_sale_id = s.id),
    'createdAt', s.created_at
  ) as details
from public.sale s
left join public.location l on l.org_id = s.org_id and l.id = s.location_id
left join public.profiles seller on seller.org_id = s.org_id and seller.id = s.user_id
left join public.profiles voider on voider.org_id = s.org_id and voider.id = s.voided_by
left join lateral (
  select
    jsonb_agg(
      jsonb_build_object(
        'id', si.id,
        'productId', si.product_id,
        'productName', p.name,
        'unit', p.unit,
        'quantity', si.quantity,
        'unitPrice', si.unit_price,
        'unitCost', private.sale_item_cost(si.id), -- null unless the owner
        'lineTotal', round(si.quantity * si.unit_price, 2)
      )
      order by p.name, si.id
    ) as list,
    string_agg(private.search_text(p.name), ' ') as search_text
  from public.sale_item si
  left join public.product p on p.org_id = si.org_id and p.id = si.product_id
  where si.org_id = s.org_id and si.sale_id = s.id
) items on true;
