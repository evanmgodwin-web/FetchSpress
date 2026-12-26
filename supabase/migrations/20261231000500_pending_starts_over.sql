-- Pending is a draft (requirements decision 306, Dec 25 2026): moving an order back to Pending clears its production start,
-- ready to ship date and typed arrival, and payments recorded before that no longer start production or make it ready.
-- The payments themselves stay. Run after 20261231000400.

alter table public.orders add column restarted_at timestamptz;

create or replace function private.orders_cycle_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text; v_deposit date; v_balance date; v_done date;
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
    select min(p.payment_date) filter (where p.type = 'deposit'), min(p.payment_date) filter (where p.type = 'balance'),
           min(p.payment_date) filter (where p.type = 'shipping' and p.created_at > coalesce(new.ready_reset_at, '-infinity'))
      into v_deposit, v_balance, v_done
      from public.payments p where p.workspace_id = new.workspace_id and p.order_id = new.id and p.voided_at is null
       and p.created_at > coalesce(new.restarted_at, '-infinity');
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

-- Orders already moved back to Pending start over too.
alter table public.orders disable trigger user;
update public.orders set restarted_at = now(), ready_reset_at = now(), cycle_status_on = null, cycle_started_on = null,
       production_done_on = null, started_set_on = null, ready_set_on = null, arrival_set_on = null, arrival_typed_on = null
 where status = 'pending' and (cycle_status_on is not null or started_set_on is not null or ready_set_on is not null or arrival_set_on is not null);
alter table public.orders enable trigger user;
