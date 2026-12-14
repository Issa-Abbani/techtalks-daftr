-- Daftr: the AI assistant (Part 3)
--
-- An assistant in the dashboard that answers questions about sales and products, and proposes
-- a sale, a product or a category that the person then confirms. The backend runs it (Claude,
-- with a fixed list of tools); the database here keeps it in bounds:
--   - its own permission, assistant.use, which the owner gives to roles (the owner has it);
--   - a switch per business (platform admins), on top of the backend's global switch;
--   - a log of every question, tool call, proposal and decision (assistant_event);
--   - proposals the person must confirm before anything is written (assistant_proposal);
--   - a sales report the assistant reads its numbers from (sales_report), so it never adds up
--     sales itself.
--
-- Spec: docs/superpowers/specs/2026-12-14-ai-assistant-design.md

insert into public.permission (key, description) values
  ('assistant.use', 'Use the AI assistant: ask about sales and products, and confirm what it proposes')
on conflict (key) do update set description = excluded.description;

-- Platform admins can turn the assistant off for one business (e.g. misuse). On by default;
-- it still needs the permission, a paid plan and the backend's own switch.
alter table public.organization add column assistant_enabled boolean not null default true;

-- ---------------------------------------------------------------------------
-- Log: every question, tool call, proposal, confirmation and refusal
-- ---------------------------------------------------------------------------

create table public.assistant_event (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organization (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  kind text not null check (kind in ('question', 'answer', 'tool', 'proposal', 'confirmed', 'cancelled', 'refused', 'error')),
  tool text check (char_length(tool) <= 64),
  detail jsonb not null default '{}'::jsonb check (pg_column_size(detail) <= 20000),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  created_at timestamptz not null default now()
);

create index assistant_event_org_idx on public.assistant_event (org_id, created_at desc);
create index assistant_event_user_idx on public.assistant_event (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Proposals: what the assistant wants to write, waiting for the person to confirm
-- ---------------------------------------------------------------------------

create table public.assistant_proposal (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organization (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('record_sale', 'create_product', 'create_category')),
  payload jsonb not null check (pg_column_size(payload) <= 20000),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled', 'failed')),
  result jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  decided_at timestamptz
);

create index assistant_proposal_user_idx on public.assistant_proposal (user_id, created_at desc);

-- Only the backend (secret key) reads and writes these: the signed-in app has no access, so a
-- proposal can't be made or confirmed except through the backend's checks.
alter table public.assistant_event enable row level security;
alter table public.assistant_proposal enable row level security;
revoke all on public.assistant_event from public, anon, authenticated;
revoke all on public.assistant_proposal from public, anon, authenticated;
grant all on public.assistant_event to service_role;
grant all on public.assistant_proposal to service_role;

-- my_context() isn't changed: assistant.use comes with the other permissions, and the app asks
-- GET /api/assistant/status whether the assistant is available.

-- ---------------------------------------------------------------------------
-- Sales report (reports.view): totals the database adds up, for the dashboard and the assistant
-- ---------------------------------------------------------------------------

-- Completed sales from p_from to p_to (Lebanese calendar days, both included, at most 366 days):
-- how many, how much, items sold, the 10 best products by revenue, and each day.
-- Takings only: costs and profit are the owner's alone and aren't part of it.
create function public.sales_report(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.current_org_id();
begin
  if v_org is null or not private.has_permission('reports.view') then
    raise exception 'You don''t have permission to see reports.' using errcode = '42501', hint = 'forbidden';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose up to a year, with the start before the end.' using errcode = '22023', hint = 'invalid_range';
  end if;

  return (
    with sales as (
      select s.id, s.total_amount, private.shop_day(s.sold_at) as day
      from public.sale s
      where s.org_id = v_org and s.status = 'completed'
        and private.shop_day(s.sold_at) between p_from and p_to
    ),
    items as (
      select si.product_id, si.quantity, si.quantity * si.unit_price as revenue
      from public.sale_item si
      join sales on sales.id = si.sale_id
      where si.org_id = v_org
    ),
    top as (
      select i.product_id, p.name, p.unit, sum(i.quantity) as quantity, sum(i.revenue) as revenue
      from items i
      join public.product p on p.id = i.product_id and p.org_id = v_org
      group by i.product_id, p.name, p.unit
      order by sum(i.revenue) desc, p.name
      limit 10
    )
    select jsonb_build_object(
      'from', p_from,
      'to', p_to,
      'currency', (select o.currency from public.organization o where o.id = v_org),
      'saleCount', (select count(*) from sales),
      'revenue', (select coalesce(sum(total_amount), 0) from sales),
      'itemsSold', (select coalesce(sum(quantity), 0) from items),
      'topProducts', coalesce((
        select jsonb_agg(jsonb_build_object('productId', t.product_id, 'name', t.name, 'unit', t.unit,
          'quantity', t.quantity, 'revenue', t.revenue) order by t.revenue desc, t.name)
        from top t
      ), '[]'::jsonb),
      'byDay', coalesce((
        select jsonb_agg(jsonb_build_object('day', d.day, 'saleCount', d.n, 'revenue', d.revenue) order by d.day)
        from (select day, count(*) as n, sum(total_amount) as revenue from sales group by day) d
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- Products at or below their reorder level (or out of stock), lowest first, at most 50.
create function public.low_stock_products()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.current_org_id();
begin
  if v_org is null or not (private.has_permission('products.view') or private.has_permission('stock.adjust')
                           or private.has_permission('sales.create')) then
    raise exception 'You don''t have permission to see products.' using errcode = '42501', hint = 'forbidden';
  end if;
  return coalesce((
    select jsonb_agg(row order by (row ->> 'quantity')::numeric, row ->> 'name')
    from (
      select jsonb_build_object('productId', p.id, 'name', p.name, 'unit', p.unit,
               'quantity', coalesce(sum(ps.quantity_on_hand), 0), 'reorderLevel', p.reorder_level) as row
      from public.product p
      left join public.product_stock ps on ps.product_id = p.id and ps.org_id = v_org
      where p.org_id = v_org and p.archived_at is null
      group by p.id
      having coalesce(sum(ps.quantity_on_hand), 0) <= coalesce(p.reorder_level, 0)
      order by coalesce(sum(ps.quantity_on_hand), 0), p.name
      limit 50
    ) low
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.sales_report(date, date) from public, anon;
revoke execute on function public.low_stock_products() from public, anon;
grant execute on function public.sales_report(date, date) to authenticated, service_role;
grant execute on function public.low_stock_products() to authenticated, service_role;
