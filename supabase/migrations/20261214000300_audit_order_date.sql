-- Backlog 50 (decision 143): changing an order's date is recorded in the order's History, like production days and freight.
-- The order date moves the estimated ready date and the projected due date, so someone reading the History should see when and what it was before.
-- Only an actual change is recorded: saving the same date again, or changing another field, adds nothing.

create function private.audit_order_date() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.order_date is distinct from old.order_date then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'order_date_change',
      jsonb_build_object('order_date', old.order_date), jsonb_build_object('order_date', new.order_date));
  end if;
  return null;
end $$;

create trigger orders_audit_order_date after update of order_date on public.orders
  for each row execute function private.audit_order_date();
