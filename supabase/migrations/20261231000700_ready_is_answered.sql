-- Ready to ship is answered, not assumed (requirements decisions 319-321, Dec 25 2026):
--   * a shipping payment no longer makes an order ready; the person is asked and the answer is saved as the ready date
--   * going from Shipped or Delivered back to In production clears the ready date
--   * a deposit dated after the order was ready or delivered does not start production
-- Ready dates that came from a shipping payment are kept as saved dates. Run after 20261231000600.

begin;

alter table public.orders disable trigger user;
update public.orders o
   set ready_set_on = least(v.paid_on, o.delivered_on)                       -- least() ignores a missing delivery date
  from (select p.order_id, min(p.payment_date) as paid_on
          from public.payments p join public.orders x on x.id = p.order_id
         where p.type = 'shipping' and p.voided_at is null
           and p.created_at > coalesce(x.ready_reset_at, '-infinity') and p.created_at > coalesce(x.restarted_at, '-infinity')
         group by p.order_id) v
 where v.order_id = o.id and o.ready_set_on is null and o.cycle_status_on is not null;
alter table public.orders enable trigger user;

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
    if old.status in ('shipped', 'delivered') and new.status = 'in_production' then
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

-- Work the dates out again with the new rules.
alter table public.orders disable trigger user;
alter table public.orders enable trigger orders_cycle_start;
update public.orders set status = status where cycle_status_on is not null;
alter table public.orders enable trigger user;

commit;
