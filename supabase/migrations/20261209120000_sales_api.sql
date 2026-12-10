-- Daftr: what the sales API needs on top of record_sale() and void_sale()
--
--   1. Editing a sale. Sales are never changed in place: edit_sale() voids the
--      sale and records a corrected copy that points back at it
--      (sale.replaces_sale_id). Stock, totals and history stay right, and the
--      original is still there to see.
--   2. sale_overview: one row per sale with everything the Sales screen shows,
--      as JSON, plus columns to filter and search by. It runs with the reader's
--      rights (security_invoker), so the sale policies apply: a cashier sees
--      only their own sales.
--   3. sale_days(): the days that have sales, for the day filter.
--
-- Shop days are counted in Lebanese time (Asia/Beirut), like the frontend's
-- lib/sales.ts: a sale at 01:00 in Beirut belongs to that day, not the one before.

-- ---------------------------------------------------------------------------
-- 1. Editing
-- ---------------------------------------------------------------------------

alter table public.sale
  add column replaces_sale_id uuid,
  -- A sale can be corrected once; the correction can itself be corrected.
  add constraint sale_replaces_sale_id_key unique (replaces_sale_id),
  add constraint sale_replaces_sale_fkey
    foreign key (org_id, replaces_sale_id) references public.sale (org_id, id);

-- Replaces a sale's items (and optionally its time) by voiding it and recording
-- a corrected copy at the same location, credited to the same seller.
-- Needs both sales.void and sales.create. Returns the new sale's id.
create function public.edit_sale(
  p_sale_id uuid,
  p_items jsonb,
  p_sold_at timestamptz default null,
  p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_permission('sales.void');
  v_sale public.sale%rowtype;
  v_new uuid;
begin
  perform private.require_permission('sales.create');

  select * into v_sale from public.sale s
  where s.id = p_sale_id and s.org_id = v_org
  for update;

  if not found then
    raise exception 'That sale does not exist.' using errcode = '22023', hint = 'sale_not_found';
  end if;
  if v_sale.status = 'void' then
    raise exception 'A cancelled sale can''t be edited.' using errcode = '22023', hint = 'sale_already_void';
  end if;

  perform public.void_sale(p_sale_id, coalesce(nullif(btrim(p_reason), ''), 'Edited'));
  v_new := public.record_sale(v_sale.location_id, p_items, coalesce(p_sold_at, v_sale.sold_at));

  update public.sale
  set replaces_sale_id = p_sale_id, user_id = v_sale.user_id
  where id = v_new;

  return v_new;
end;
$$;

revoke execute on function public.edit_sale(uuid, jsonb, timestamptz, text) from public, anon;
grant execute on function public.edit_sale(uuid, jsonb, timestamptz, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Reading
-- ---------------------------------------------------------------------------

-- The Lebanese calendar day of a moment.
create function private.shop_day(p_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$
  select (p_at at time zone 'Asia/Beirut')::date
$$;

-- Text prepared for "contains" search, the same way as normalizeForSearch() in
-- frontend/lib/products.ts: no accents or Arabic short vowels, no tatweel, one
-- kind of alef, lower case, single spaces. The backend prepares the search box
-- text the same way.
create function private.search_text(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(
    lower(translate(
      -- NFKD splits a letter from its marks (é = e + ´, أ = ا + hamza); then the marks go.
      regexp_replace(normalize(coalesce(p_text, ''), nfkd), '[̀-ًͯ-ٰٟـ]', '', 'g'),
      'أإآ', 'ااا'
    )),
    '\s+', ' ', 'g'
  ))
$$;

revoke execute on function private.shop_day(timestamptz) from public, anon;
revoke execute on function private.search_text(text) from public, anon;
grant execute on function private.shop_day(timestamptz) to authenticated, service_role;
grant execute on function private.search_text(text) to authenticated, service_role;

create view public.sale_overview
with (security_invoker = true)
as
select
  s.id,
  s.org_id,
  s.status,
  s.sold_at,
  s.user_id,
  private.shop_day(s.sold_at) as sold_on,
  -- Every product name in the sale, prepared for search.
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
        'unitCost', si.unit_cost,
        'lineTotal', round(si.quantity * si.unit_price, 2)
      )
      order by p.name, si.id
    ) as list,
    string_agg(private.search_text(p.name), ' ') as search_text
  from public.sale_item si
  left join public.product p on p.org_id = si.org_id and p.id = si.product_id
  where si.org_id = s.org_id and si.sale_id = s.id
) items on true;

revoke all on public.sale_overview from public, anon, authenticated;
grant select on public.sale_overview to authenticated;

-- The days that have sales, newest first, as a JSON array of "YYYY-MM-DD".
create function public.sale_days(p_status public.sale_status default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(d.day order by d.day desc), '[]'::jsonb)
  from (
    select distinct private.shop_day(s.sold_at) as day
    from public.sale s
    where p_status is null or s.status = p_status
  ) d
$$;

revoke execute on function public.sale_days(public.sale_status) from public, anon;
grant execute on function public.sale_days(public.sale_status) to authenticated;
