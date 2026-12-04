-- Milestone 1 / 07: row level security. GENERATED PATTERN: every business table is readable and writable
-- only by members of the row's workspace; writes also re-check the workspace (WITH CHECK).
-- Privileges are granted explicitly and minimally; anon gets nothing.

alter table public.workspaces        enable row level security;
alter table public.workspace_members enable row level security;
alter table public.order_counters    enable row level security;   -- no policies: server triggers only
alter table public.suppliers enable row level security;
alter table public.brands enable row level security;
alter table public.systems enable row level security;
alter table public.products enable row level security;
alter table public.supplier_products enable row level security;
alter table public.orders enable row level security;
alter table public.order_lines enable row level security;
alter table public.payments enable row level security;
alter table public.files enable row level security;
alter table public.audit_events enable row level security;

revoke all on all tables in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
grant all on all tables in schema public to service_role;

-- workspaces: members read; owners may rename / change time zone (currency is locked by trigger).
grant select on public.workspaces to authenticated;
grant update (name, timezone) on public.workspaces to authenticated;
create policy workspaces_select on public.workspaces for select to authenticated
  using (id in (select private.member_workspace_ids()));
create policy workspaces_update on public.workspaces for update to authenticated
  using (id in (select private.owner_workspace_ids()))
  with check (id in (select private.owner_workspace_ids()));

-- workspace_members: members see the roster; only owners manage it. Creating a workspace is service-role only.
grant select, insert, delete on public.workspace_members to authenticated;
grant update (role) on public.workspace_members to authenticated;
create policy workspace_members_select on public.workspace_members for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy workspace_members_insert on public.workspace_members for insert to authenticated
  with check (workspace_id in (select private.owner_workspace_ids()));
create policy workspace_members_update on public.workspace_members for update to authenticated
  using (workspace_id in (select private.owner_workspace_ids()))
  with check (workspace_id in (select private.owner_workspace_ids()));
create policy workspace_members_delete on public.workspace_members for delete to authenticated
  using (workspace_id in (select private.owner_workspace_ids()));

-- suppliers
grant select, insert, update on public.suppliers to authenticated;
create policy suppliers_select on public.suppliers for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy suppliers_update on public.suppliers for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- brands
grant select, insert, update, delete on public.brands to authenticated;
create policy brands_select on public.brands for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy brands_insert on public.brands for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy brands_update on public.brands for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy brands_delete on public.brands for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- systems
grant select, insert, update, delete on public.systems to authenticated;
create policy systems_select on public.systems for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy systems_insert on public.systems for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy systems_update on public.systems for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy systems_delete on public.systems for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- products
grant select, insert, update, delete on public.products to authenticated;
create policy products_select on public.products for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy products_insert on public.products for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy products_update on public.products for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy products_delete on public.products for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- supplier_products
grant select, insert, update on public.supplier_products to authenticated;
create policy supplier_products_select on public.supplier_products for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy supplier_products_insert on public.supplier_products for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy supplier_products_update on public.supplier_products for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- orders
grant select, insert, update on public.orders to authenticated;
create policy orders_select on public.orders for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy orders_insert on public.orders for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids())
    and created_by = (select auth.uid()));
create policy orders_update on public.orders for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- order_lines
grant select, insert, update, delete on public.order_lines to authenticated;
create policy order_lines_select on public.order_lines for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy order_lines_insert on public.order_lines for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy order_lines_update on public.order_lines for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy order_lines_delete on public.order_lines for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- payments
grant select, insert, update on public.payments to authenticated;
create policy payments_select on public.payments for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy payments_insert on public.payments for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids())
    and created_by = (select auth.uid()));
create policy payments_update on public.payments for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- files
grant select, insert on public.files to authenticated;
create policy files_select on public.files for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy files_insert on public.files for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids())
    and uploaded_by = (select auth.uid()));

-- audit_events
grant select on public.audit_events to authenticated;
create policy audit_events_select on public.audit_events for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- Sanity: the helper functions used by policies must be callable by signed-in users.
