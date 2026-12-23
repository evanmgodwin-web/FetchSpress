-- Reorder soon: snooze (backlog 76 slice 2, decision 248).
-- One row per product: the team has snoozed it from the Reorder soon list until snoozed_until. Shared by the whole workspace.
-- stock_at_snooze is the cartons on hand when it was snoozed, so the snooze can end early if the product then runs out.
-- Unsnoozing deletes the row. Written by the signed-in member under row-level security.

create table public.reorder_snoozes (
  id              uuid not null default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  product_id      uuid not null,
  snoozed_until   date not null,
  stock_at_snooze numeric not null default 0,
  snoozed_by      uuid default auth.uid() references auth.users (id) on delete set null,
  snoozed_by_name text check (snoozed_by_name is null or char_length(snoozed_by_name) <= 120),
  snoozed_at      timestamptz not null default now(),
  primary key (workspace_id, product_id),
  unique (workspace_id, id),
  foreign key (workspace_id, product_id) references public.products (workspace_id, id) on delete cascade
);

alter table public.reorder_snoozes enable row level security;
grant select, insert, update, delete on public.reorder_snoozes to authenticated;
create policy reorder_snoozes_select on public.reorder_snoozes for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy reorder_snoozes_insert on public.reorder_snoozes for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy reorder_snoozes_update on public.reorder_snoozes for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy reorder_snoozes_delete on public.reorder_snoozes for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
