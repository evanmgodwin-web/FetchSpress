-- Home page to-do list (requirements decision 175, requested Dec 20 2026).
-- A task has a title, an optional projected due date and one of three statuses: open, on hold, completed.
-- Tasks belong to a workspace and are shared by its members (any member can add, change, complete and delete them).
-- The table is written directly under row-level security, like the Shopify ignore list.

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  title         text not null check (btrim(title) <> '' and char_length(title) <= 300),
  due_on        date,
  status        text not null default 'open' check (status in ('open', 'on_hold', 'completed')),
  completed_at  timestamptz,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  row_version   bigint not null default 1,
  unique (workspace_id, id)
);
create index tasks_workspace_status_idx on public.tasks (workspace_id, status, due_on);

create trigger tasks_touch before update on public.tasks for each row execute function private.touch_business_row();

-- completed_at follows the status: stamped when a task becomes completed, cleared when it moves back.
create function private.tasks_completed_at() returns trigger language plpgsql as $$
begin
  if new.status = 'completed' then
    if tg_op = 'INSERT' or old.status is distinct from 'completed' then new.completed_at := now(); else new.completed_at := old.completed_at; end if;
  else
    new.completed_at := null;
  end if;
  return new;
end $$;
create trigger tasks_completed_at before insert or update on public.tasks for each row execute function private.tasks_completed_at();

alter table public.tasks enable row level security;
grant select, insert, update, delete on public.tasks to authenticated;
create policy tasks_select on public.tasks for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy tasks_update on public.tasks for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy tasks_delete on public.tasks for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
