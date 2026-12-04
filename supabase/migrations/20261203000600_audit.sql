-- Milestone 1 / 06: append-only audit trail written by triggers (not by clients).

create table public.audit_events (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  actor_id        uuid,                                  -- no FK: history outlives user deletion
  occurred_at     timestamptz not null default now(),    -- timestamptz is stored as UTC
  table_name      text not null,
  record_id       uuid not null,
  action          text not null,
  previous_values jsonb,
  new_values      jsonb,
  unique (workspace_id, id)
);
create index audit_events_record_idx on public.audit_events (workspace_id, table_name, record_id, occurred_at);
create index audit_events_time_idx   on public.audit_events (workspace_id, occurred_at desc);

create function private.audit_events_append_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    return old;   -- whole workspace is being deleted
  end if;
  raise exception 'audit events are append-only' using errcode = 'restrict_violation';
end $$;
create trigger audit_events_append_only before update or delete on public.audit_events
  for each row execute function private.audit_events_append_only();

create function private.log_audit(p_ws uuid, p_table text, p_record uuid, p_action text, p_prev jsonb, p_new jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_events (workspace_id, actor_id, table_name, record_id, action, previous_values, new_values)
  values (p_ws, private.current_actor(), p_table, p_record, p_action, p_prev, p_new);
$$;

-- Payment voids.
create function private.audit_payment_void() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.voided_at is null and new.voided_at is not null then
    perform private.log_audit(new.workspace_id, 'payments', new.id, 'payment_void',
      jsonb_build_object('order_id', old.order_id, 'type', old.type, 'amount', old.amount,
                         'payment_date', old.payment_date, 'confirmation_number', old.confirmation_number),
      jsonb_build_object('voided_at', new.voided_at, 'void_reason', new.void_reason));
  end if;
  return null;
end $$;
create trigger payments_audit after update on public.payments
  for each row execute function private.audit_payment_void();

-- Supplier price (catalogue cost) updates.
create function private.audit_supplier_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.current_unit_cost is distinct from old.current_unit_cost then
    perform private.log_audit(new.workspace_id, 'supplier_products', new.id, 'supplier_cost_update',
      jsonb_build_object('supplier_id', old.supplier_id, 'product_id', old.product_id, 'current_unit_cost', old.current_unit_cost),
      jsonb_build_object('current_unit_cost', new.current_unit_cost));
  end if;
  return null;
end $$;
create trigger supplier_products_audit after update on public.supplier_products
  for each row execute function private.audit_supplier_cost();

-- Freight adjustments (quoted charge or method).
create function private.audit_freight() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.quoted_shipping_charge is distinct from old.quoted_shipping_charge
     or new.freight_method is distinct from old.freight_method then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'freight_adjustment',
      jsonb_build_object('quoted_shipping_charge', old.quoted_shipping_charge, 'freight_method', old.freight_method),
      jsonb_build_object('quoted_shipping_charge', new.quoted_shipping_charge, 'freight_method', new.freight_method));
  end if;
  return null;
end $$;
create trigger orders_audit after update on public.orders
  for each row execute function private.audit_freight();

-- Order line price/quantity changes on an order that already existed before this transaction.
-- ("Submitted" is undefined in the spec because there is no draft status; see change log.)
create function private.audit_order_lines() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_order uuid; v_ws uuid;
begin
  if tg_op = 'DELETE' then v_order := old.order_id; v_ws := old.workspace_id;
  else v_order := new.order_id; v_ws := new.workspace_id; end if;

  if not exists (select 1 from public.orders o where o.id = v_order and o.created_at < now()) then
    return null;   -- order is being created in this very transaction
  end if;

  if tg_op = 'INSERT' then
    perform private.log_audit(v_ws, 'order_lines', new.id, 'order_line_added', null,
      jsonb_build_object('order_id', new.order_id, 'product_id', new.product_id, 'sku', new.sku_snapshot,
                         'quantity', new.quantity, 'unit_cost', new.unit_cost));
  elsif tg_op = 'UPDATE' then
    if new.quantity is distinct from old.quantity or new.unit_cost is distinct from old.unit_cost then
      perform private.log_audit(v_ws, 'order_lines', new.id, 'order_line_changed',
        jsonb_build_object('quantity', old.quantity, 'unit_cost', old.unit_cost),
        jsonb_build_object('quantity', new.quantity, 'unit_cost', new.unit_cost));
    end if;
  else
    perform private.log_audit(v_ws, 'order_lines', old.id, 'order_line_removed',
      jsonb_build_object('order_id', old.order_id, 'product_id', old.product_id, 'sku', old.sku_snapshot,
                         'quantity', old.quantity, 'unit_cost', old.unit_cost), null);
  end if;
  return null;
end $$;
create trigger order_lines_audit after insert or update or delete on public.order_lines
  for each row execute function private.audit_order_lines();
