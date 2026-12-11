-- Carrier tracking link per order. Web links only, so the Track button can never open a script or file URL.
alter table public.orders add column tracking_url text;
alter table public.orders add constraint orders_tracking_url_web check (
  tracking_url is null or (length(tracking_url) <= 2048 and tracking_url ~* '^https?://[^[:space:]]+$')
);

-- Audit changes (set, replaced, removed).
create function private.audit_tracking_url() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.tracking_url is distinct from old.tracking_url then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'tracking_url_change',
      jsonb_build_object('tracking_url', old.tracking_url), jsonb_build_object('tracking_url', new.tracking_url));
  end if;
  return null;
end $$;
create trigger orders_audit_tracking_url after update of tracking_url on public.orders
  for each row execute function private.audit_tracking_url();
