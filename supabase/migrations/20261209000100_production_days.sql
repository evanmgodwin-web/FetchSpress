-- Production days and the Finances forecast (requirements decisions 22-27).
-- production_days: required whole business days from the order date to the estimated ready date.
-- production_ends_on: derived estimated ready date; any unpaid product balance is projected due that day.

-- Business-day arithmetic. Weekends are skipped; holidays are not modeled. Day 1 is the first business day
-- after the start date. Pure date math, so it is safe to expose and to use in a generated column.
create function public.add_business_days(p_start date, p_days integer) returns date
language plpgsql immutable set search_path = '' as $$
declare r date := p_start; i integer := 0;
begin
  if p_start is null or p_days is null then return null; end if;
  if p_days < 0 then raise exception 'p_days must not be negative' using errcode = '22023'; end if;
  while i < p_days loop
    r := r + 1;
    if extract(isodow from r) < 6 then i := i + 1; end if;
  end loop;
  return r;
end $$;
revoke all on function public.add_business_days(date, integer) from public;
grant execute on function public.add_business_days(date, integer) to authenticated, service_role;

-- Existing orders have no recorded value. They are backfilled with 30 so the column can be required; review them.
alter table public.orders add column production_days integer;
update public.orders set production_days = 30 where production_days is null;
alter table public.orders alter column production_days set not null;
alter table public.orders add constraint orders_production_days_range check (production_days between 1 and 365);

alter table public.orders add column production_ends_on date
  generated always as (public.add_business_days(order_date, production_days)) stored;

create index orders_production_ends_idx on public.orders (workspace_id, production_ends_on)
  where status in ('pending', 'in_production', 'shipped', 'delivered');

-- Audit production-day changes (they move the projected due date).
create function private.audit_production_days() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.production_days is distinct from old.production_days then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'production_days_change',
      jsonb_build_object('production_days', old.production_days), jsonb_build_object('production_days', new.production_days));
  end if;
  return null;
end $$;
create trigger orders_audit_production_days after update of production_days on public.orders
  for each row execute function private.audit_production_days();

-- Projection of unpaid product balances, one row per order. RLS applies through security_invoker.
-- balance_due = product subtotal minus active deposit and balance payments (freight and shipping payments excluded).
-- Canceled orders and fully paid orders are omitted.
create view public.projected_payments with (security_invoker = true) as
select o.workspace_id, o.id as order_id, o.order_number, o.supplier_id, o.status, o.order_date, o.production_days,
       o.production_ends_on as due_on, t.product_subtotal,
       t.product_paid, greatest(t.product_subtotal - t.product_paid, 0)::numeric(14,2) as balance_due
from public.orders o
cross join lateral (
  select coalesce((select sum(round(l.quantity * l.unit_cost, 2)) from public.order_lines l where l.order_id = o.id and l.workspace_id = o.workspace_id), 0)::numeric(14,2) as product_subtotal,
         coalesce((select sum(p.amount) from public.payments p
                   where p.order_id = o.id and p.workspace_id = o.workspace_id and p.voided_at is null and p.type <> 'shipping'), 0)::numeric(14,2) as product_paid
) t
where o.status <> 'canceled' and t.product_subtotal - t.product_paid > 0;
grant select on public.projected_payments to authenticated;
