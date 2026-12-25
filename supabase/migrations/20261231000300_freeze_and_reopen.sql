-- Passed arrival estimates stay put, and an order moved back can stop being ready (requirements decision 300, Dec 25 2026).
--   * order_ship_freezes: the shipping days behind an estimated arrival that had already passed, kept just before a change
--     to the supplier's average or settings would move it. It applies only while the order's ship date is the same.
--   * ready_reset_at: shipping payments recorded before this no longer make the order ready
-- Run after 20261231000200.

alter table public.orders add column ready_reset_at timestamptz;

create table public.order_ship_freezes (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null unique,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  ship_on      date not null,
  days         integer not null check (days >= 0),
  unique (workspace_id, id),
  foreign key (workspace_id, order_id) references public.orders (workspace_id, id) on delete cascade
);
create index order_ship_freezes_ws_idx on public.order_ship_freezes (workspace_id);
alter table public.order_ship_freezes enable row level security;
revoke all on public.order_ship_freezes from anon, authenticated;
grant select on public.order_ship_freezes to authenticated;
grant all on public.order_ship_freezes to service_role;
create policy order_ship_freezes_select on public.order_ship_freezes for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- Called before the change is written, so it sees the estimate as it was shown.
create function private.freeze_passed_arrivals(p_ws uuid, p_supplier uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare tz text; today date; transit integer;
begin
  select w.timezone into tz from public.workspaces w where w.id = p_ws;
  today := (now() at time zone coalesce(tz, 'UTC'))::date;
  select case when s.use_actual_shipping then coalesce(
           (select round(avg(o.delivered_on - o.production_done_on))::integer from public.orders o
             where o.workspace_id = p_ws and o.supplier_id = p_supplier and o.status = 'delivered'
               and o.deleted_at is null and o.delivered_on - o.production_done_on > 0),
           s.default_ship_days)
         else s.default_ship_days end
    into transit from public.suppliers s where s.workspace_id = p_ws and s.id = p_supplier;
  if transit is null then return; end if;
  insert into public.order_ship_freezes (order_id, workspace_id, ship_on, days)
  select o.id, o.workspace_id, coalesce(o.production_done_on, o.production_ends_on), transit
    from public.orders o
   where o.workspace_id = p_ws and o.supplier_id = p_supplier and o.deleted_at is null and o.arrival_set_on is null
     and o.status in ('in_production', 'shipped') and (o.status = 'shipped' or o.production_done_on is not null)
     and coalesce(o.production_done_on, o.production_ends_on) + transit < today
  on conflict (order_id) do update set ship_on = excluded.ship_on, days = excluded.days
    where public.order_ship_freezes.ship_on is distinct from excluded.ship_on;
end $$;

create function private.orders_freeze_arrivals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'delivered' then perform private.freeze_passed_arrivals(new.workspace_id, new.supplier_id); end if;
  elsif (old.status = 'delivered' or new.status = 'delivered')
      and (new.status, new.delivered_on, new.production_done_on, new.deleted_at)
          is distinct from (old.status, old.delivered_on, old.production_done_on, old.deleted_at) then
    perform private.freeze_passed_arrivals(old.workspace_id, old.supplier_id);
  end if;
  return new;
end $$;
-- Named to run after the other date triggers, so it sees the worked-out dates.
create trigger orders_z_freeze before insert or update on public.orders
  for each row execute function private.orders_freeze_arrivals();

create function private.suppliers_freeze_arrivals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.default_ship_days, new.use_actual_shipping) is distinct from (old.default_ship_days, old.use_actual_shipping) then
    perform private.freeze_passed_arrivals(old.workspace_id, old.id);
  end if;
  return new;
end $$;
create trigger suppliers_freeze_arrivals before update on public.suppliers
  for each row execute function private.suppliers_freeze_arrivals();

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
           min(p.payment_date) filter (where p.type = 'shipping' and p.created_at > coalesce(new.ready_reset_at, '-infinity'))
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
