-- Cycle time does not run while an order is Pending (requirements decision 177, requested Dec 20 2026; backlog 52b).
-- An order's cycle time now starts on the day it first leaves Pending (or on its order date when it was never Pending).
-- orders.cycle_started_on holds that day; it is NULL while an order has never left Pending. The system sets it; clients cannot.
--   * created not Pending: starts on the order date (and follows the order date if that is edited, as before)
--   * created Pending: no start; set to today (workspace time zone) when the status first becomes anything but Pending
--   * moved back to Pending later: the clock is hidden while Pending and carries on from the same start afterwards
-- The delivered cycle time (cycle_time_days) and the Orders list (orders_list.cycle_days) now count from that day, and show
-- nothing while the order is Pending.

alter table public.orders add column cycle_started_on date;

-- Existing orders: everything that is not Pending started on its order date, exactly as cycle time was counted until now.
alter table public.orders disable trigger user;
update public.orders set cycle_started_on = order_date where status <> 'pending';
alter table public.orders enable trigger user;

create function private.orders_cycle_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text;
begin
  if tg_op = 'INSERT' then
    new.cycle_started_on := case when new.status = 'pending' then null else new.order_date end;
    return new;
  end if;
  new.cycle_started_on := old.cycle_started_on;            -- clients cannot edit it
  if new.order_date is distinct from old.order_date and old.cycle_started_on is not distinct from old.order_date then
    new.cycle_started_on := new.order_date;                -- a start that was the order date follows it
  end if;
  if old.status = 'pending' and new.status <> 'pending' and new.cycle_started_on is null then
    select w.timezone into tz from public.workspaces w where w.id = new.workspace_id;
    new.cycle_started_on := (now() at time zone coalesce(tz, 'UTC'))::date;
  end if;
  return new;
end $$;
create trigger orders_cycle_start before insert or update on public.orders
  for each row execute function private.orders_cycle_start();

-- Delivered cycle time counts from the start day.
alter table public.orders drop column cycle_time_days;
alter table public.orders add column cycle_time_days integer generated always as (delivered_on - cycle_started_on) stored;

-- The Orders list: no cycle time while Pending, otherwise from the start day. The start day is added at the end.
create or replace view public.orders_list with (security_invoker = true) as
select o.id, o.workspace_id, o.order_number, o.order_date, o.status, o.supplier_id, o.tracking_url, o.production_ends_on, o.delivered_on,
       s.name::text as supplier_name,
       ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end) / 100.0)::numeric(14, 2) as grand_total,
       case when o.status = 'canceled' then null
            else ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end - t.paid) / 100.0)::numeric(14, 2) end as balance,
       case when o.delivered_on is not null then o.delivered_on - coalesce(o.cycle_started_on, o.order_date)
            when o.status in ('canceled', 'pending') then null
            else greatest(current_date - coalesce(o.cycle_started_on, o.order_date), 0) end as cycle_days,
       case when o.status = 'canceled' then null else coalesce(o.delivered_on, o.production_ends_on) end as completion_on,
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
