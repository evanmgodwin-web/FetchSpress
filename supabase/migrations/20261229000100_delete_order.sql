-- Delete an order (decision 294). The order is hidden everywhere, not erased: payments cannot be deleted and the history
-- stays whole, so a mistake can be put back by clearing deleted_at. Run once, on staging and on production.
begin;

alter table public.orders add column deleted_at timestamptz, add column deleted_by uuid;

-- Restrictive policies are added on top of the member policies: a deleted order, and everything on it, is not readable.
create policy orders_not_deleted on public.orders as restrictive for select to authenticated
  using (deleted_at is null);
create policy order_lines_not_deleted on public.order_lines as restrictive for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_lines.order_id));
create policy order_freight_charges_not_deleted on public.order_freight_charges as restrictive for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_freight_charges.order_id));
create policy payments_not_deleted on public.payments as restrictive for select to authenticated
  using (exists (select 1 from public.orders o where o.id = payments.order_id));
create policy files_not_deleted on public.files as restrictive for select to authenticated
  using (order_id is null or exists (select 1 from public.orders o where o.id = files.order_id));

create function public.delete_order(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_number text;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select o.workspace_id, o.order_number into v_ws, v_number from public.orders o where o.id = p_order_id and o.deleted_at is null for update;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  update public.orders set deleted_at = now(), deleted_by = auth.uid() where id = p_order_id;
  perform private.log_audit(v_ws, 'orders', p_order_id, 'order_deleted', jsonb_build_object('order_number', v_number), null);
end $$;
revoke all on function public.delete_order(uuid) from public, anon;
grant execute on function public.delete_order(uuid) to authenticated, service_role;

commit;
