-- Editing a supplier's shipping settings can bring passed arrival dates up to date, when the user says so
-- (requirements decision 301, requested Dec 25 2026). Run after 20261231000300.
grant delete on public.order_ship_freezes to authenticated;
create policy order_ship_freezes_delete on public.order_ship_freezes for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
