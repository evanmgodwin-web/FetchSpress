-- A draft that is canceled never started (requirements decision 324, Dec 26 2026): reopening it starts production that day,
-- not on the day it was canceled. Drafts canceled before this keep the date they have. Run after 20261231000800.

begin;

create or replace function private.orders_cycle_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text; v_deposit date; v_balance date; v_end date;
begin
  if tg_op = 'INSERT' then
    new.restarted_at := null;
    new.cycle_status_on := case when new.status in ('pending', 'canceled') then null else new.order_date end;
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
    if old.status in ('pending', 'canceled') and new.status in ('in_production', 'shipped', 'delivered') and new.cycle_status_on is null then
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
