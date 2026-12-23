-- The Orders list can be sorted by how many products an order has (requirements decision 243, requested Dec 23 2026).
-- orders_list gets one more column at the end, product_count (distinct products on the order). Nothing else changes;
-- the view keeps its grants. Until this runs, every other sort keeps working and only "Products" fails.

create or replace view public.orders_list with (security_invoker = true) as
select o.id, o.workspace_id, o.order_number, o.order_date, o.status, o.supplier_id, o.tracking_url, o.production_ends_on, o.delivered_on,
       s.name::text as supplier_name,
       ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end) / 100.0)::numeric(14, 2) as grand_total,
       case when o.status = 'canceled' then null
            else ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end - t.paid) / 100.0)::numeric(14, 2) end as balance,
       case when o.delivered_on is not null then o.delivered_on - coalesce(o.cycle_started_on, o.order_date)
            when o.status in ('canceled', 'pending') then null
            else greatest(current_date - coalesce(o.cycle_started_on, o.order_date), 0) end as cycle_days,
       case when o.status in ('canceled', 'pending') then null else coalesce(o.delivered_on, o.production_ends_on) end as completion_on,
       o.cycle_started_on,
       t.pcount as product_count
from public.orders o
join public.suppliers s on s.workspace_id = o.workspace_id and s.id = o.supplier_id
cross join lateral (
  select
    (select coalesce(sum(round(l.quantity * round(l.unit_cost * 10000) / 100)), 0)
       from public.order_lines l where l.workspace_id = o.workspace_id and l.order_id = o.id) as sub,
    (select count(*) from public.order_freight_charges f where f.workspace_id = o.workspace_id and f.order_id = o.id) as freight_n,
    (select coalesce(sum(round(f.amount * 100)), 0)
       from public.order_freight_charges f where f.workspace_id = o.workspace_id and f.order_id = o.id) as freight,
    (select coalesce(sum(round(p.amount * 100)), 0)
       from public.payments p where p.workspace_id = o.workspace_id and p.order_id = o.id and p.voided_at is null and p.type = 'shipping') as ship,
    (select coalesce(sum(round(p.amount * 100)), 0)
       from public.payments p where p.workspace_id = o.workspace_id and p.order_id = o.id and p.voided_at is null) as paid,
    (select count(distinct l.product_id) from public.order_lines l where l.workspace_id = o.workspace_id and l.order_id = o.id) as pcount
) t;
