-- Production time and cycle time are separate, and the dates can be corrected (requirements decision 287, requested Dec 24 2026).
--   * production starts on the first deposit; with no deposit, on the day worked out from the status (or an earlier balance payment)
--   * production time ends on the first shipping payment (ready to ship)
--   * cycle time ends at delivery
-- The *_set_on columns hold a date the user entered; when empty the date is worked out as above. arrival_set_on is the
-- user's own target delivery date.

alter table public.orders add column started_set_on date;
alter table public.orders add column ready_set_on date;
alter table public.orders add column arrival_set_on date;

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
      new.production_done_on := coalesce(new.ready_set_on, v_done);
      -- entered after the fact with no earlier payment
      if new.started_set_on is null and new.production_done_on < new.cycle_started_on then
        new.cycle_started_on := least(new.order_date, new.production_done_on);
      end if;
    end if;
  end if;
  return new;
end $$;

-- Corrections are recorded in the order's History.
create function private.audit_order_dates() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.started_set_on, new.ready_set_on, new.arrival_set_on) is distinct from (old.started_set_on, old.ready_set_on, old.arrival_set_on) then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'cycle_dates_change',
      jsonb_build_object('started_on', old.started_set_on, 'ready_on', old.ready_set_on, 'arrival_on', old.arrival_set_on),
      jsonb_build_object('started_on', new.started_set_on, 'ready_on', new.ready_set_on, 'arrival_on', new.arrival_set_on));
  end if;
  return null;
end $$;
create trigger orders_audit_order_dates after update on public.orders
  for each row execute function private.audit_order_dates();

-- Existing orders.
alter table public.orders disable trigger user;
update public.orders o set
  cycle_started_on = case when o.status <> 'canceled' and p.done < coalesce(p.deposit, least(o.cycle_status_on, p.balance)) then least(o.order_date, p.done)
                          else coalesce(p.deposit, least(o.cycle_status_on, p.balance)) end
from (
  select order_id, min(payment_date) filter (where type = 'deposit') as deposit, min(payment_date) filter (where type = 'balance') as balance,
         min(payment_date) filter (where type = 'shipping') as done
    from public.payments where voided_at is null group by order_id
) p
where p.order_id = o.id and o.cycle_status_on is not null;
alter table public.orders enable trigger user;

alter table public.orders drop column cycle_time_days;
alter table public.orders add column cycle_time_days integer generated always as (delivered_on - cycle_started_on) stored;

create or replace view public.orders_list with (security_invoker = true) as
select o.id, o.workspace_id, o.order_number, o.order_date, o.status, o.supplier_id, o.tracking_url, o.production_ends_on, o.delivered_on,
       s.name::text as supplier_name,
       ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end) / 100.0)::numeric(14, 2) as grand_total,
       case when o.status = 'canceled' then null
            else ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end - t.paid) / 100.0)::numeric(14, 2) end as balance,
       case when o.status in ('canceled', 'pending') then null
            else greatest(coalesce(o.delivered_on, current_date) - coalesce(o.cycle_started_on, o.order_date), 0) end as cycle_days,
       case when o.status in ('canceled', 'pending') then null else coalesce(o.delivered_on, o.production_ends_on) end as completion_on,
       o.cycle_started_on,
       t.pcount as product_count,
       o.production_done_on,
       o.arrival_set_on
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
