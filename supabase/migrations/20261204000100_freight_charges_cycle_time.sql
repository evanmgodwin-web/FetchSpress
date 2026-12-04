-- Change 2026-12-03 (evening): several freight charges per order, and order cycle time.
-- See docs/Phase-1-Requirements.md, decisions 13-15.

-- ---------------------------------------------------------------- freight charges
create table public.order_freight_charges (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  order_id     uuid not null,
  method       public.freight_method,          -- optional: Express or Ocean Freight
  amount       public.money_amt not null,      -- 0 is allowed: an explicit "no freight charge"
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  row_version  bigint not null default 1,
  unique (workspace_id, id),
  foreign key (workspace_id, order_id) references public.orders (workspace_id, id)
);
create index order_freight_charges_order_idx on public.order_freight_charges (workspace_id, order_id);
create trigger order_freight_charges_touch before update on public.order_freight_charges
  for each row execute function private.touch_business_row();

-- Keep what was already entered: one charge per order that had a quoted amount.
insert into public.order_freight_charges (workspace_id, order_id, method, amount, created_by)
select workspace_id, id, freight_method, quoted_shipping_charge, created_by
  from public.orders
 where quoted_shipping_charge is not null;

drop trigger orders_audit on public.orders;
drop function private.audit_freight();
alter table public.orders drop column quoted_shipping_charge;
alter table public.orders drop column freight_method;

-- Audit trail, recorded against the order whose total changes.
create function private.audit_freight_charges() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log_audit(new.workspace_id, 'orders', new.order_id, 'freight_charge_added', null,
      jsonb_build_object('method', new.method, 'amount', new.amount));
  elsif tg_op = 'UPDATE' then
    if new.amount is distinct from old.amount or new.method is distinct from old.method then
      perform private.log_audit(new.workspace_id, 'orders', new.order_id, 'freight_adjustment',
        jsonb_build_object('method', old.method, 'amount', old.amount),
        jsonb_build_object('method', new.method, 'amount', new.amount));
    end if;
  else
    -- Skip when the whole workspace is being deleted (cascade): the audit row would have no parent.
    if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      perform private.log_audit(old.workspace_id, 'orders', old.order_id, 'freight_charge_removed',
        jsonb_build_object('method', old.method, 'amount', old.amount), null);
    end if;
  end if;
  return null;
end $$;
create trigger order_freight_charges_audit after insert or update or delete on public.order_freight_charges
  for each row execute function private.audit_freight_charges();

-- Row level security: same pattern as every other business table.
alter table public.order_freight_charges enable row level security;
grant select, insert, update, delete on public.order_freight_charges to authenticated;
grant all on public.order_freight_charges to service_role;
create policy order_freight_charges_select on public.order_freight_charges for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy order_freight_charges_insert on public.order_freight_charges for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()) and created_by = (select auth.uid()));
create policy order_freight_charges_update on public.order_freight_charges for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy order_freight_charges_delete on public.order_freight_charges for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- ---------------------------------------------------------------- cycle time
alter table public.orders add column delivered_on date;

-- Set by the system when status becomes Delivered (date in the workspace time zone); cleared when it leaves Delivered.
-- Named so it fires after orders_assign_number and before orders_guard / orders_touch.
create function private.orders_delivered_on() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text;
begin
  if new.status = 'delivered' then
    if tg_op = 'INSERT' or old.status is distinct from 'delivered' then
      select w.timezone into tz from public.workspaces w where w.id = new.workspace_id;
      new.delivered_on := (now() at time zone coalesce(tz, 'UTC'))::date;
    else
      new.delivered_on := old.delivered_on;      -- clients cannot edit it
    end if;
  else
    new.delivered_on := null;
  end if;
  return new;
end $$;
create trigger orders_delivered_on before insert or update on public.orders
  for each row execute function private.orders_delivered_on();

-- Days from order date to delivery; NULL until the order is delivered.
alter table public.orders add column cycle_time_days integer generated always as (delivered_on - order_date) stored;
