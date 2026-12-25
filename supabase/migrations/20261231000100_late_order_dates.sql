-- Late orders move their dates (requirements decision 298, requested Dec 25 2026).
--   * shipped_marked_on: the day an order was marked Shipped. It stands in for the ready to ship date when none was entered
--     and no shipping payment was made. Moving the order back clears it.
--   * arrival_typed_on: the day the user typed an estimated arrival date, so only delay after that day is added to it.
--   * balance due: the ready date once there is one; until then the estimated ship date, or today when that has passed.

alter table public.orders add column shipped_marked_on date;
alter table public.orders add column arrival_typed_on date;

create or replace function private.orders_late_dates() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text; today date;
begin
  select w.timezone into tz from public.workspaces w where w.id = new.workspace_id;
  today := (now() at time zone coalesce(tz, 'UTC'))::date;
  if tg_op = 'INSERT' then
    new.shipped_marked_on := case when new.status = 'shipped' then today end;
    new.arrival_typed_on := case when new.arrival_set_on is not null then today end;
  else
    new.shipped_marked_on := case
      when new.status in ('pending', 'in_production', 'canceled') then null
      when new.status = 'shipped' and old.status not in ('shipped', 'delivered') then today
      else old.shipped_marked_on end;
    new.arrival_typed_on := case
      when new.arrival_set_on is null then null
      when new.arrival_set_on is distinct from old.arrival_set_on then today
      else old.arrival_typed_on end;
  end if;
  return new;
end $$;
-- Named to run before orders_cycle_start, which reads shipped_marked_on.
create trigger orders_a_late_dates before insert or update on public.orders
  for each row execute function private.orders_late_dates();

create or replace function private.orders_cycle_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text; v_deposit date; v_balance date; v_done date;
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
    select min(p.payment_date) filter (where p.type = 'deposit'), min(p.payment_date) filter (where p.type = 'balance'),
           min(p.payment_date) filter (where p.type = 'shipping')
      into v_deposit, v_balance, v_done
      from public.payments p where p.workspace_id = new.workspace_id and p.order_id = new.id and p.voided_at is null;
    new.cycle_started_on := coalesce(new.started_set_on, v_deposit, least(new.cycle_status_on, v_balance));   -- least() ignores a missing payment
    if new.status <> 'canceled' then
      new.production_done_on := coalesce(new.ready_set_on, v_done,
        case when new.shipped_marked_on is not null then least(new.shipped_marked_on, new.delivered_on) end);
      -- entered after the fact with no earlier payment
      if new.started_set_on is null and new.production_done_on < new.cycle_started_on then
        new.cycle_started_on := least(new.order_date, new.production_done_on);
      end if;
    end if;
  end if;
  return new;
end $$;

-- Dates already typed count delay from today.
alter table public.orders disable trigger user;
update public.orders o set arrival_typed_on = (now() at time zone coalesce(w.timezone, 'UTC'))::date
from public.workspaces w where w.id = o.workspace_id and o.arrival_set_on is not null;
alter table public.orders enable trigger user;

create or replace view public.projected_payments with (security_invoker = true) as
select o.workspace_id, o.id as order_id, o.order_number, o.supplier_id, o.status, o.order_date, o.production_days,
       coalesce(o.production_done_on,
         case when o.status = 'in_production' then greatest(o.production_ends_on, (now() at time zone coalesce(w.timezone, 'UTC'))::date)
              when o.status = 'delivered' then coalesce(o.delivered_on, o.production_ends_on)
              else o.production_ends_on end) as due_on,
       t.product_subtotal,
       t.product_paid, greatest(t.product_subtotal - t.product_paid, 0)::numeric(14,2) as balance_due
from public.orders o
join public.workspaces w on w.id = o.workspace_id
cross join lateral (
  select coalesce((select sum(round(l.quantity * l.unit_cost, 2)) from public.order_lines l where l.order_id = o.id and l.workspace_id = o.workspace_id), 0)::numeric(14,2) as product_subtotal,
         coalesce((select sum(p.amount) from public.payments p
                   where p.order_id = o.id and p.workspace_id = o.workspace_id and p.voided_at is null and p.type <> 'shipping'), 0)::numeric(14,2) as product_paid
) t
where o.status not in ('canceled', 'pending') and t.product_subtotal - t.product_paid > 0;
