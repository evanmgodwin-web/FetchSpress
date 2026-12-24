-- Cycle time follows the payments (requirements decision 280, requested Dec 24 2026), so an order entered after the fact is measured right.
--   * production starts on the first deposit or balance payment, when that is earlier than the day the system recorded
--   * production is complete on the first shipping payment; cycle time ends there (an order without one still ends at delivery)
-- orders.cycle_status_on keeps the day worked out from the order's status (as before), so voiding a payment puts it back.
-- orders.cycle_started_on and orders.production_done_on are set by the system; clients cannot write them.

alter table public.orders add column cycle_status_on date;
alter table public.orders add column production_done_on date;

create or replace function private.orders_cycle_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text; v_paid date; v_done date;
begin
  if tg_op = 'INSERT' then
    new.cycle_status_on := case when new.status = 'pending' then null else new.order_date end;
  else
    new.cycle_status_on := old.cycle_status_on;
    if new.order_date is distinct from old.order_date and old.cycle_status_on is not distinct from old.order_date then
      new.cycle_status_on := new.order_date;               -- a start that was the order date follows it
    end if;
    if old.status = 'pending' and new.status <> 'pending' and new.cycle_status_on is null then
      select w.timezone into tz from public.workspaces w where w.id = new.workspace_id;
      new.cycle_status_on := (now() at time zone coalesce(tz, 'UTC'))::date;
    end if;
  end if;
  new.cycle_started_on := null;
  new.production_done_on := null;
  if new.cycle_status_on is not null then
    select min(p.payment_date) filter (where p.type <> 'shipping'), min(p.payment_date) filter (where p.type = 'shipping')
      into v_paid, v_done
      from public.payments p where p.workspace_id = new.workspace_id and p.order_id = new.id and p.voided_at is null;
    new.cycle_started_on := least(new.cycle_status_on, v_paid);   -- least() ignores a missing payment
    if new.status <> 'canceled' and v_done is not null then
      new.production_done_on := v_done;
      if v_done < new.cycle_started_on then                -- entered after the fact with no earlier payment
        new.cycle_started_on := least(new.order_date, v_done);
      end if;
    end if;
  end if;
  return new;
end $$;

-- A payment added or voided works the order's dates out again (the trigger above does the work).
create function private.payments_refresh_order_dates() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.orders set updated_at = updated_at where workspace_id = new.workspace_id and id = new.order_id;
  return null;
end $$;
create trigger payments_order_dates after insert or update on public.payments
  for each row execute function private.payments_refresh_order_dates();

-- Existing orders.
alter table public.orders disable trigger user;
update public.orders set cycle_status_on = cycle_started_on;
update public.orders o set
  cycle_started_on = case when o.status <> 'canceled' and p.done < least(o.cycle_status_on, p.paid) then least(o.order_date, p.done)
                          else least(o.cycle_status_on, p.paid) end,
  production_done_on = case when o.status <> 'canceled' then p.done end
from (
  select order_id, min(payment_date) filter (where type <> 'shipping') as paid, min(payment_date) filter (where type = 'shipping') as done
    from public.payments where voided_at is null group by order_id
) p
where p.order_id = o.id and o.cycle_status_on is not null;
alter table public.orders enable trigger user;

alter table public.orders drop column cycle_time_days;
alter table public.orders add column cycle_time_days integer generated always as
  (case when cycle_started_on is null then null else coalesce(production_done_on, delivered_on) - cycle_started_on end) stored;

create or replace view public.orders_list with (security_invoker = true) as
select o.id, o.workspace_id, o.order_number, o.order_date, o.status, o.supplier_id, o.tracking_url, o.production_ends_on, o.delivered_on,
       s.name::text as supplier_name,
       ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end) / 100.0)::numeric(14, 2) as grand_total,
       case when o.status = 'canceled' then null
            else ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end - t.paid) / 100.0)::numeric(14, 2) end as balance,
       case when o.status in ('canceled', 'pending') then null
            else greatest(coalesce(o.production_done_on, o.delivered_on, current_date) - coalesce(o.cycle_started_on, o.order_date), 0) end as cycle_days,
       case when o.status in ('canceled', 'pending') then null else coalesce(o.delivered_on, o.production_ends_on) end as completion_on,
       o.cycle_started_on,
       t.pcount as product_count,
       o.production_done_on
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
