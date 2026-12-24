-- The delivery date can be corrected (requirements decision 281, requested Dec 24 2026).
-- It is still set to today when an order is marked Delivered; after that it can be changed, to a day from the order date to today.
-- Each change is recorded in the order's History.

create or replace function private.orders_delivered_on() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text; v_today date;
begin
  if new.status <> 'delivered' then
    new.delivered_on := null;
    return new;
  end if;
  select w.timezone into tz from public.workspaces w where w.id = new.workspace_id;
  v_today := (now() at time zone coalesce(tz, 'UTC'))::date;
  if tg_op = 'INSERT' or old.status is distinct from 'delivered' then
    new.delivered_on := v_today;
  elsif new.delivered_on is null then
    new.delivered_on := old.delivered_on;
  elsif new.delivered_on is distinct from old.delivered_on then
    if new.delivered_on > v_today then
      raise exception 'the delivery date cannot be in the future' using errcode = 'check_violation';
    end if;
    if new.delivered_on < new.order_date then
      raise exception 'the delivery date cannot be before the order date' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;

create function private.audit_delivered_on() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- only a correction: marking Delivered (or leaving it) is already a status change
  if old.delivered_on is not null and new.delivered_on is not null and new.delivered_on <> old.delivered_on then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'delivery_date_change',
      jsonb_build_object('delivered_on', old.delivered_on), jsonb_build_object('delivered_on', new.delivered_on));
  end if;
  return null;
end $$;
create trigger orders_audit_delivered_on after update of delivered_on on public.orders
  for each row execute function private.audit_delivered_on();
