-- The Stock changes page's history (GET /api/inventory/stock-adjustments).
--
-- stock_history: one row per stock change recorded by hand (a product's first count,
-- a delivery, waste or a correction), never a sale, for products still in the list.
-- search_text is the product's name and barcode, folded like product_overview's, so
-- the page can search the history by product.
--
-- security_invoker: the caller's row level security applies, so people see the
-- history only when stock_movement's policy lets them.

create view public.stock_history
with (security_invoker = true)
as
select
  m.id,
  m.org_id,
  m.product_id,
  m.type,
  m.quantity_delta,
  m.reason,
  m.created_at,
  private.search_text(p.name || ' ' || coalesce(p.sku, '')) as search_text
from public.stock_movement m
join public.product p on p.org_id = m.org_id and p.id = m.product_id
where m.type in ('initial', 'restock', 'adjustment', 'waste')
  and p.archived_at is null;

revoke all on public.stock_history from public, anon, authenticated;
grant select on public.stock_history to authenticated;
