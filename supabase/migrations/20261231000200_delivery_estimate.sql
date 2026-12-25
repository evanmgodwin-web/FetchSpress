-- Estimates and dates through an order's life (requirements decision 299, requested Dec 25 2026).
--   * delivered_estimate_on: the arrival estimated while the order was open, saved when it is marked Delivered
--   * a Pending order is a draft: it has no start or ready date, also after being moved back
--   * a shipping payment dated after delivery does not put the ready date after it
-- Run after 20261231000100.

alter table public.orders add column delivered_estimate_on date;

create or replace function private.orders_late_dates() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text; today date; transit integer;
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
  -- The estimate an order is judged against once delivered: what it was while open, worked out from the row as it stood.
  if tg_op = 'INSERT' or new.status <> 'delivered' then
    new.delivered_estimate_on := null;
  elsif old.status = 'delivered' then
    new.delivered_estimate_on := old.delivered_estimate_on;
  elsif old.status in ('in_production', 'shipped') then
    select case when s.use_actual_shipping then coalesce(
             (select round(avg(o.delivered_on - o.production_done_on))::integer from public.orders o
               where o.workspace_id = old.workspace_id and o.supplier_id = old.supplier_id and o.status = 'delivered'
                 and o.deleted_at is null and o.delivered_on - o.production_done_on > 0),
             s.default_ship_days)
           else s.default_ship_days end
      into transit from public.suppliers s where s.workspace_id = old.workspace_id and s.id = old.supplier_id;
    new.delivered_estimate_on := coalesce(old.arrival_set_on, coalesce(old.production_ends_on, old.production_done_on) + transit);
  else
    new.delivered_estimate_on := null;
  end if;
  return new;
end $$;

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
  if new.cycle_status_on is not null and new.status <> 'pending' then
    select min(p.payment_date) filter (where p.type = 'deposit'), min(p.payment_date) filter (where p.type = 'balance'),
           min(p.payment_date) filter (where p.type = 'shipping')
      into v_deposit, v_balance, v_done
      from public.payments p where p.workspace_id = new.workspace_id and p.order_id = new.id and p.voided_at is null;
    new.cycle_started_on := coalesce(new.started_set_on, v_deposit, least(new.cycle_status_on, v_balance));   -- least() ignores a missing payment
    if new.status <> 'canceled' then
      new.production_done_on := coalesce(new.ready_set_on, case when v_done is not null then least(v_done, new.delivered_on) end,   -- a payment after delivery stands at the delivery
        case when new.shipped_marked_on is not null then least(new.shipped_marked_on, new.delivered_on) end);
      -- entered after the fact with no earlier payment
      if new.started_set_on is null and new.production_done_on < new.cycle_started_on then
        new.cycle_started_on := least(new.order_date, new.production_done_on);
      end if;
    end if;
  end if;
  return new;
end $$;

-- Orders already moved back to Pending.
alter table public.orders disable trigger user;
update public.orders set cycle_started_on = null, production_done_on = null where status = 'pending';
alter table public.orders enable trigger user;
