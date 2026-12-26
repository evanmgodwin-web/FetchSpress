-- A typed arrival that falls before the ready to ship date is replaced by the ready date plus the shipping time
-- (requirements decision 313). Once that has passed it stays put like any other estimate, so orders with a typed arrival and a
-- ready date keep their shipping days too. A typed date that still stands ignores the kept figure. Run after 20261231000500.

create or replace function private.freeze_passed_arrivals(p_ws uuid, p_supplier uuid) returns void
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
   where o.workspace_id = p_ws and o.supplier_id = p_supplier and o.deleted_at is null
     and (o.arrival_set_on is null or o.production_done_on is not null)
     and o.status in ('in_production', 'shipped') and (o.status = 'shipped' or o.production_done_on is not null)
     and coalesce(o.production_done_on, o.production_ends_on) + transit < today
  on conflict (order_id) do update set ship_on = excluded.ship_on, days = excluded.days
    where public.order_ship_freezes.ship_on is distinct from excluded.ship_on;
end $$;
