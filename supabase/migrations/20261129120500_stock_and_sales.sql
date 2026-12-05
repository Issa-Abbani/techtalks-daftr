-- Daftr: stock and sales functions
--
-- product_stock, sale, sale_item and stock_movement are never written directly by
-- the app. These functions do it, each in one transaction, so stock levels always
-- equal the sum of their movements and a sale's total always equals its items.
--
-- Call them from the app with supabase.rpc('record_sale', { ... }) etc.
-- When several stock rows change, they are touched in product/location id order,
-- so two sales at the same moment can't deadlock each other.

-- Writes one movement and updates the running total it belongs to.
create function private.apply_stock_movement(
  p_org uuid,
  p_location uuid,
  p_product uuid,
  p_user uuid,
  p_sale uuid,
  p_type public.movement_type,
  p_delta numeric,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.stock_movement (org_id, location_id, product_id, user_id, sale_id, type, quantity_delta, reason)
  values (p_org, p_location, p_product, p_user, p_sale, p_type, p_delta, nullif(btrim(p_reason), ''));

  insert into public.product_stock as ps (org_id, location_id, product_id, quantity_on_hand)
  values (p_org, p_location, p_product, p_delta)
  on conflict (location_id, product_id)
  do update set quantity_on_hand = ps.quantity_on_hand + excluded.quantity_on_hand;
end;
$$;

create function private.require_active_location(p_org uuid, p_location uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.location l
    where l.id = p_location and l.org_id = p_org and l.archived_at is null
  ) then
    raise exception 'That location does not exist or is archived.'
      using errcode = '22023', hint = 'location_not_found';
  end if;
end;
$$;

create function private.require_active_product(p_org uuid, p_product uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.product p
    where p.id = p_product and p.org_id = p_org and p.archived_at is null
  ) then
    raise exception 'That product does not exist or is archived.'
      using errcode = '22023', hint = 'product_not_found';
  end if;
end;
$$;

revoke execute on function private.apply_stock_movement(uuid, uuid, uuid, uuid, uuid, public.movement_type, numeric, text) from public, anon, authenticated;
revoke execute on function private.require_active_location(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.require_active_product(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- record_sale
-- ---------------------------------------------------------------------------

-- p_items: [{ "product_id": "...", "quantity": 2, "unit_price": 1.50 }, ...]
-- unit_price is optional and defaults to the product's sell_price.
-- Returns the new sale's id.
create function public.record_sale(
  p_location_id uuid,
  p_items jsonb,
  p_sold_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_permission('sales.create');
  v_user uuid := (select auth.uid());
  v_sale uuid;
  v_item record;
  v_total numeric(14, 2) := 0;
begin
  perform private.require_active_location(v_org, p_location_id);

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'A sale needs at least one product.' using errcode = '22023', hint = 'sale_empty';
  end if;

  if p_sold_at > now() + interval '5 minutes' then
    raise exception 'A sale can''t be in the future.' using errcode = '22023', hint = 'sold_at_future';
  end if;

  insert into public.sale (org_id, location_id, user_id, sold_at)
  values (v_org, p_location_id, v_user, coalesce(p_sold_at, now()))
  returning id into v_sale;

  for v_item in
    select
      x.product_id,
      x.quantity::numeric(12, 3) as quantity,
      coalesce(x.unit_price, p.sell_price)::numeric(14, 2) as unit_price,
      p.cost_price,
      p.id as found_id
    from jsonb_to_recordset(p_items) as x (product_id uuid, quantity numeric, unit_price numeric)
    left join public.product p
      on p.id = x.product_id and p.org_id = v_org and p.archived_at is null
    order by x.product_id
  loop
    if v_item.found_id is null then
      raise exception 'A product in this sale does not exist or is archived.'
        using errcode = '22023', hint = 'product_not_found';
    end if;
    if v_item.quantity is null or v_item.quantity <= 0 then
      raise exception 'Each quantity must be more than 0.' using errcode = '22023', hint = 'quantity_invalid';
    end if;
    if v_item.unit_price < 0 then
      raise exception 'A price can''t be negative.' using errcode = '22023', hint = 'price_invalid';
    end if;

    insert into public.sale_item (org_id, sale_id, product_id, quantity, unit_price, unit_cost)
    values (v_org, v_sale, v_item.product_id, v_item.quantity, v_item.unit_price, v_item.cost_price);

    perform private.apply_stock_movement(
      v_org, p_location_id, v_item.product_id, v_user, v_sale, 'sale', -v_item.quantity, null
    );

    v_total := v_total + round(v_item.quantity * v_item.unit_price, 2);
  end loop;

  update public.sale set total_amount = v_total where id = v_sale;
  return v_sale;
end;
$$;

-- ---------------------------------------------------------------------------
-- void_sale
-- ---------------------------------------------------------------------------

-- Marks a sale void and puts its stock back. The sale and its items stay for the record.
create function public.void_sale(p_sale_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_permission('sales.void');
  v_user uuid := (select auth.uid());
  v_sale public.sale%rowtype;
  v_item record;
begin
  select * into v_sale from public.sale s
  where s.id = p_sale_id and s.org_id = v_org
  for update;

  if not found then
    raise exception 'That sale does not exist.' using errcode = '22023', hint = 'sale_not_found';
  end if;
  if v_sale.status = 'void' then
    raise exception 'This sale is already void.' using errcode = '22023', hint = 'sale_already_void';
  end if;

  update public.sale
  set status = 'void', voided_at = now(), voided_by = v_user, void_reason = nullif(btrim(p_reason), '')
  where id = p_sale_id;

  for v_item in
    select si.product_id, sum(si.quantity) as quantity
    from public.sale_item si
    where si.org_id = v_org and si.sale_id = p_sale_id
    group by si.product_id
    order by si.product_id
  loop
    perform private.apply_stock_movement(
      v_org, v_sale.location_id, v_item.product_id, v_user, p_sale_id, 'sale_void', v_item.quantity, p_reason
    );
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- adjust_stock
-- ---------------------------------------------------------------------------

-- Stock in, out or corrected at one location.
--   initial, restock  -> p_quantity_delta must be positive
--   waste             -> must be negative
--   adjustment        -> either sign (the difference found on a recount)
create function public.adjust_stock(
  p_location_id uuid,
  p_product_id uuid,
  p_type public.movement_type,
  p_quantity_delta numeric,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_permission('stock.adjust');
  v_delta numeric(12, 3) := p_quantity_delta::numeric(12, 3);
begin
  if p_type not in ('initial', 'restock', 'adjustment', 'waste') then
    raise exception 'Use record_sale, void_sale or transfer_stock for this kind of change.'
      using errcode = '22023', hint = 'movement_type_invalid';
  end if;
  if v_delta is null or v_delta = 0 then
    raise exception 'Enter a quantity other than 0.' using errcode = '22023', hint = 'quantity_invalid';
  end if;
  if p_type in ('initial', 'restock') and v_delta < 0 then
    raise exception 'Stock coming in must be a positive number.' using errcode = '22023', hint = 'quantity_invalid';
  end if;
  if p_type = 'waste' and v_delta > 0 then
    raise exception 'Waste must be a negative number.' using errcode = '22023', hint = 'quantity_invalid';
  end if;

  perform private.require_active_location(v_org, p_location_id);
  perform private.require_active_product(v_org, p_product_id);

  perform private.apply_stock_movement(
    v_org, p_location_id, p_product_id, (select auth.uid()), null, p_type, v_delta, p_reason
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- transfer_stock
-- ---------------------------------------------------------------------------

-- Moves stock from one location to another: two 'transfer' movements, one out, one in.
create function public.transfer_stock(
  p_from_location_id uuid,
  p_to_location_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_permission('stock.adjust');
  v_user uuid := (select auth.uid());
  v_quantity numeric(12, 3) := p_quantity::numeric(12, 3);
begin
  if p_from_location_id = p_to_location_id then
    raise exception 'Pick two different locations.' using errcode = '22023', hint = 'transfer_same_location';
  end if;
  if v_quantity is null or v_quantity <= 0 then
    raise exception 'Enter a quantity more than 0.' using errcode = '22023', hint = 'quantity_invalid';
  end if;

  perform private.require_active_location(v_org, p_from_location_id);
  perform private.require_active_location(v_org, p_to_location_id);
  perform private.require_active_product(v_org, p_product_id);

  -- Lower location id first, so opposite transfers at the same moment can't deadlock.
  if p_from_location_id < p_to_location_id then
    perform private.apply_stock_movement(v_org, p_from_location_id, p_product_id, v_user, null, 'transfer', -v_quantity, p_reason);
    perform private.apply_stock_movement(v_org, p_to_location_id, p_product_id, v_user, null, 'transfer', v_quantity, p_reason);
  else
    perform private.apply_stock_movement(v_org, p_to_location_id, p_product_id, v_user, null, 'transfer', v_quantity, p_reason);
    perform private.apply_stock_movement(v_org, p_from_location_id, p_product_id, v_user, null, 'transfer', -v_quantity, p_reason);
  end if;
end;
$$;

revoke execute on function public.record_sale(uuid, jsonb, timestamptz) from public, anon;
revoke execute on function public.void_sale(uuid, text) from public, anon;
revoke execute on function public.adjust_stock(uuid, uuid, public.movement_type, numeric, text) from public, anon;
revoke execute on function public.transfer_stock(uuid, uuid, uuid, numeric, text) from public, anon;
grant execute on function public.record_sale(uuid, jsonb, timestamptz) to authenticated;
grant execute on function public.void_sale(uuid, text) to authenticated;
grant execute on function public.adjust_stock(uuid, uuid, public.movement_type, numeric, text) to authenticated;
grant execute on function public.transfer_stock(uuid, uuid, uuid, numeric, text) to authenticated;
