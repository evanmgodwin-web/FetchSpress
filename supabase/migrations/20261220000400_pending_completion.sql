-- No estimated completion date while an order is Pending, and production days count from the day it leaves Pending
-- (requirements decision 178, requested Dec 20 2026).
--   * orders.production_ends_on is now add_business_days(cycle_started_on, production_days). cycle_started_on is the day the
--     order first left Pending (or its order date when it never was Pending; decision 177), so it is empty while an order
--     is Pending and every order that is not Pending keeps exactly the date it has today.
--   * projected_payments leaves Pending orders out: nothing is projected until the supplier confirms and production starts.
--   * orders_list shows no completion date for Pending orders (the Orders list sorts by it).
-- A generated column cannot change its expression, so the two views that read it are dropped and rebuilt, with their grants.

drop view public.projected_payments;
drop view public.orders_list;
alter table public.orders drop column production_ends_on;
alter table public.orders add column production_ends_on date
  generated always as (public.add_business_days(cycle_started_on, production_days)) stored;
create index orders_production_ends_idx on public.orders (workspace_id, production_ends_on)
  where status in ('pending', 'in_production', 'shipped', 'delivered');

create view public.orders_list with (security_invoker = true) as
select o.id, o.workspace_id, o.order_number, o.order_date, o.status, o.supplier_id, o.tracking_url, o.production_ends_on, o.delivered_on,
       s.name::text as supplier_name,
       ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end) / 100.0)::numeric(14, 2) as grand_total,
       case when o.status = 'canceled' then null
            else ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end - t.paid) / 100.0)::numeric(14, 2) end as balance,
       case when o.delivered_on is not null then o.delivered_on - coalesce(o.cycle_started_on, o.order_date)
            when o.status in ('canceled', 'pending') then null
            else greatest(current_date - coalesce(o.cycle_started_on, o.order_date), 0) end as cycle_days,
       case when o.status in ('canceled', 'pending') then null else coalesce(o.delivered_on, o.production_ends_on) end as completion_on,
       o.cycle_started_on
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
       from public.payments p where p.workspace_id = o.workspace_id and p.order_id = o.id and p.voided_at is null) as paid
) t;

create view public.projected_payments with (security_invoker = true) as
select o.workspace_id, o.id as order_id, o.order_number, o.supplier_id, o.status, o.order_date, o.production_days,
       o.production_ends_on as due_on, t.product_subtotal,
       t.product_paid, greatest(t.product_subtotal - t.product_paid, 0)::numeric(14,2) as balance_due
from public.orders o
cross join lateral (
  select coalesce((select sum(round(l.quantity * l.unit_cost, 2)) from public.order_lines l where l.order_id = o.id and l.workspace_id = o.workspace_id), 0)::numeric(14,2) as product_subtotal,
         coalesce((select sum(p.amount) from public.payments p
                   where p.order_id = o.id and p.workspace_id = o.workspace_id and p.voided_at is null and p.type <> 'shipping'), 0)::numeric(14,2) as product_paid
) t
where o.status not in ('canceled', 'pending') and t.product_subtotal - t.product_paid > 0;

grant select on public.orders_list, public.projected_payments to authenticated, service_role;
