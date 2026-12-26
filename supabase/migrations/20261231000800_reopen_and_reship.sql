-- Two order status edge cases (requirements decision 323, Dec 25 2026):
--   * reopening a canceled order into production clears its ready to ship date
--   * an order moved from Delivered back to Shipped that was never marked Shipped counts as marked that day
-- Run after 20261231000700.

begin;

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
      when new.status = 'shipped' and old.status <> 'shipped'
           and (old.status <> 'delivered' or old.shipped_marked_on is null) then today   -- never marked Shipped before: today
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
    -- a date that had passed stays as it was shown
    transit := coalesce((select f.days from public.order_ship_freezes f
       where f.order_id = old.id and f.ship_on = coalesce(old.production_done_on, old.production_ends_on)), transit);
    new.delivered_estimate_on := coalesce(old.arrival_set_on, coalesce(old.production_ends_on, old.production_done_on) + transit);
  else
    new.delivered_estimate_on := null;
  end if;
  return new;
end $$;

create or replace function private.orders_cycle_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text; v_deposit date; v_balance date; v_end date;
begin
  if tg_op = 'INSERT' then
    new.restarted_at := null;
    new.cycle_status_on := case when new.status = 'pending' then null else new.order_date end;
  else
    new.restarted_at := old.restarted_at;
    new.cycle_status_on := old.cycle_status_on;
    if new.order_date is distinct from old.order_date and old.cycle_status_on is not distinct from old.order_date then
      new.cycle_status_on := new.order_date;               -- a start that was the order date follows it
    end if;
    if old.status in ('shipped', 'delivered', 'canceled') and new.status = 'in_production' then
      new.ready_set_on := null;
    end if;
    if old.status <> 'pending' and new.status = 'pending' then
      new.restarted_at := clock_timestamp();
      new.ready_reset_at := new.restarted_at;
      new.cycle_status_on := null;
      new.started_set_on := null;
      new.ready_set_on := null;
      new.arrival_set_on := null;
      new.arrival_typed_on := null;
      delete from public.order_ship_freezes f where f.order_id = new.id;
    end if;
    if old.status = 'pending' and new.status <> 'pending' and new.cycle_status_on is null then
      select w.timezone into tz from public.workspaces w where w.id = new.workspace_id;
      new.cycle_status_on := (now() at time zone coalesce(tz, 'UTC'))::date;
    end if;
  end if;
  new.cycle_started_on := null;
  new.production_done_on := null;
  if new.cycle_status_on is not null then
    if new.status <> 'canceled' then
      new.production_done_on := coalesce(new.ready_set_on,
        case when new.shipped_marked_on is not null then least(new.shipped_marked_on, new.delivered_on) end);
    end if;
    v_end := coalesce(new.production_done_on, new.delivered_on);
    select min(p.payment_date) filter (where p.type = 'deposit'), min(p.payment_date) filter (where p.type = 'balance')
      into v_deposit, v_balance
      from public.payments p where p.workspace_id = new.workspace_id and p.order_id = new.id and p.voided_at is null
       and p.created_at > coalesce(new.restarted_at, '-infinity');
    if v_deposit > v_end then v_deposit := null; end if;                     -- paid after the fact: it did not start production
    new.cycle_started_on := coalesce(new.started_set_on, v_deposit, least(new.cycle_status_on, v_balance));   -- least() ignores a missing payment
    -- entered after the fact with no earlier payment
    if new.started_set_on is null and v_end < new.cycle_started_on then
      new.cycle_started_on := least(new.order_date, v_end);
    end if;
  end if;
  return new;
end $$;

commit;
